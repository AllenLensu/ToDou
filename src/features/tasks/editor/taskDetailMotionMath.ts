export type TitleFace = {
  family: string
  weight: string
  size: number
  line: number
  spacing: string
  color: string
  width: number
  indent: number
  wrap: boolean
  ellipsis: boolean
  decoration: string
}

export type TitlePoint = {
  x: number
  middle: number
  size: number
  clip: number
  height: number
  inset: number
  face: TitleFace
}

export type SurfaceMode = 'expand' | 'predictive-back'

export type RowBand = {
  topInset: number
  bottomInset: number
}

export type NarrowSurfaceFrame = {
  detailTransform: string
  detailClipPath: string
  detailOpacity: number
  bodyOpacity: number
  listTransform: string
  showDivider: boolean
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function interpolateTitlePoint(from: TitlePoint, to: TitlePoint, progress: number): TitlePoint {
  const at = (a: number, b: number) => a + (b - a) * progress
  return {
    x: at(from.x, to.x),
    middle: at(from.middle, to.middle),
    size: at(from.size, to.size),
    height: at(from.height, to.height),
    clip: at(from.clip, to.clip),
    inset: at(from.inset, to.inset),
    face: progress < 0.5 ? from.face : to.face,
  }
}

/** 仅计算合成层 transform 与 clip-path，供每帧 rAF 零重排更新使用。 */
export function computeTitleFrame(
  point: TitlePoint,
  face: TitleFace,
  dockOrigin?: { left: number; top: number },
): { transform: string; clipPath: string } {
  const scale = face.size > 0 ? point.size / face.size : 1
  const rightClip = Math.max(0, face.width - face.indent - point.clip / scale)
  const leftClip = Math.max(0, point.inset / scale)
  const tx = point.x - (dockOrigin?.left ?? 0) - face.indent * scale
  const ty = point.middle - (dockOrigin?.top ?? 0) - (face.line * scale) / 2
  return {
    clipPath: `inset(0 ${rightClip.toFixed(2)}px max(0px, calc(100% - ${(point.height / scale).toFixed(2)}px)) ${leftClip.toFixed(2)}px)`,
    transform: `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${scale.toFixed(4)})`,
  }
}

/**
 * 窄屏（<=820px）全屏详情与 Android 预测返回共用的合成层表面帧计算。
 * progress = 0 表示列表态，progress = 1 表示详情完全展开态。
 */
export function computeNarrowSurfaceFrame(
  progress: number,
  mode: SurfaceMode,
  returning: boolean,
  rowBand?: RowBand,
): NarrowSurfaceFrame {
  const u = clamp(progress, 0, 1)
  if (mode === 'predictive-back') {
    const gesture = 1 - u
    const detailOpacity = gesture > 0.85 ? clamp(1 - (gesture - 0.85) / 0.15, 0, 1) : 1
    return {
      detailTransform: `translateX(${(gesture * 32).toFixed(2)}%)`,
      detailClipPath: 'inset(0px)',
      detailOpacity: Number(detailOpacity.toFixed(4)),
      bodyOpacity: 1,
      listTransform: `translateX(${(-u * 12).toFixed(2)}px)`,
      showDivider: gesture > 0.005,
    }
  }

  const inv = 1 - u
  const detailClipPath = rowBand
    ? `inset(${(inv * rowBand.topInset).toFixed(1)}px 0 ${(inv * rowBand.bottomInset).toFixed(1)}px 0)`
    : `inset(${(inv * 12).toFixed(1)}% 0 0 0)`
  const bodyOpacity = returning
    ? clamp((u - 0.68) / 0.32, 0, 1)
    : clamp((u - 0.45) / 0.55, 0, 1)
  return {
    detailTransform: `translateY(${((1 - progress) * 16).toFixed(2)}px)`,
    detailClipPath,
    detailOpacity: 1,
    bodyOpacity: Number(bodyOpacity.toFixed(4)),
    listTransform: `translateX(${(-u * 12).toFixed(2)}px)`,
    showDivider: false,
  }
}
