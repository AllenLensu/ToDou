export type SpringTier = 'micro' | 'glide'

export interface SpringSpec {
  readonly stiffness: number
  readonly damping: number
  readonly mass: number
  readonly durationMs: number
  readonly maxOvershoot: number
}

/**
 * 项目动效正规范两档统一弹簧令牌：
 * - micro（微反馈档）：过冲上限 <= 6%（k=400, c=28, ζ=0.70, 理论过冲 4.60%, 380ms 收敛）
 * - glide（大位移防裁切档）：过冲上限 <= 1%（k=420, c=35, ζ=0.854, 理论过冲 0.58%, 400ms 收敛）
 */
export const SPRING_SPECS: Readonly<Record<SpringTier, SpringSpec>> = {
  micro: { stiffness: 400, damping: 28, mass: 1, durationMs: 380, maxOvershoot: 0.06 },
  glide: { stiffness: 420, damping: 35, mass: 1, durationMs: 400, maxOvershoot: 0.01 },
}

/** 单位阶跃响应理论过冲比（欠阻尼返回 > 0，临界/过阻尼返回 0）。 */
export function springOvershoot(spec: Pick<SpringSpec, 'stiffness' | 'damping' | 'mass'>): number {
  const dampingRatio = spec.damping / (2 * Math.sqrt(spec.stiffness * spec.mass))
  if (dampingRatio >= 1) return 0
  return Math.exp((-Math.PI * dampingRatio) / Math.sqrt(1 - dampingRatio ** 2))
}

/** 直接求解欠阻尼弹簧。时间以秒计，速度单位为 px/s。 */
export function createUnderdampedSpring(stiffness: number, damping: number, mass = 1) {
  const accelerationRate = stiffness / mass
  const decayRate = damping / (2 * mass)
  const frequency = Math.sqrt(accelerationRate - decayRate ** 2)

  return (position: number, velocity: number, target: number, seconds: number) => {
    if (seconds <= 0) return { position, velocity }
    const offset = position - target
    const decay = Math.exp(-decayRate * seconds)
    const cosine = Math.cos(frequency * seconds)
    const sineOverFrequency = Math.sin(frequency * seconds) / frequency
    return {
      position: target + decay * (offset * cosine + (velocity + decayRate * offset) * sineOverFrequency),
      velocity: decay * (velocity * cosine - (decayRate * velocity + accelerationRate * offset) * sineOverFrequency),
    }
  }
}

export const stepMicroSpring = createUnderdampedSpring(
  SPRING_SPECS.micro.stiffness,
  SPRING_SPECS.micro.damping,
  SPRING_SPECS.micro.mass,
)

export const stepGlideSpring = createUnderdampedSpring(
  SPRING_SPECS.glide.stiffness,
  SPRING_SPECS.glide.damping,
  SPRING_SPECS.glide.mass,
)

function sampleSpring(spec: Pick<SpringSpec, 'stiffness' | 'damping' | 'mass' | 'durationMs'>, samples: number) {
  const step = createUnderdampedSpring(spec.stiffness, spec.damping, spec.mass)
  return Array.from({ length: samples + 1 }, (_, index) => {
    if (index === 0 || index === samples) return index / samples
    return Number(step(0, 0, 1, index / samples * spec.durationMs / 1000).position.toFixed(4))
  })
}

/** 将同一组物理参数采样为 CSS / WAAPI 缓动字符串。 */
export function sampleSpringLinear(spec: Pick<SpringSpec, 'stiffness' | 'damping' | 'mass' | 'durationMs'>, samples = 20): string {
  const points = sampleSpring(spec, samples).map((value, index) =>
    index === 0 || index === samples ? String(value) : `${value} ${Math.round(index / samples * 100)}%`)
  return `linear(${points.join(', ')})`
}

export const SPRING_LINEAR: Readonly<Record<SpringTier, string>> = {
  micro: sampleSpringLinear(SPRING_SPECS.micro),
  glide: sampleSpringLinear(SPRING_SPECS.glide),
}

/** 旧 WebView 直接插值同一组采样关键帧，结束时释放合成层。 */
export function animateGlide(element: HTMLElement, duration: number, frame: (progress: number) => Keyframe) {
  const sampled = typeof CSS !== 'undefined' && !CSS.supports('animation-timing-function', SPRING_LINEAR.glide)
  const frames = sampled ? sampleSpring(SPRING_SPECS.glide, 20).map(frame) : [frame(0), frame(1)]
  return element.animate(frames, { duration, easing: sampled ? 'linear' : SPRING_LINEAR.glide, fill: 'none' })
}

export const springAxis = () => ({ position: 0, velocity: 0, target: 0 })

/** 每帧同步推进各轴；改目标保留速度，立即定位和收敛时归零。 */
export function animateSprings(
  axes: ReturnType<typeof springAxis>[], step: ReturnType<typeof createUnderdampedSpring>, paint: () => void,
  positionThreshold = 0.1, velocityThreshold = 1,
) {
  let frame = 0, lastTime = 0
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
  }
  function snap() {
    stop()
    for (const axis of axes) {
      axis.position = axis.target
      axis.velocity = 0
    }
    paint()
  }
  function tick(time: number) {
    const seconds = (time - lastTime) / 1000
    lastTime = time
    for (const axis of axes) {
      const next = step(axis.position, axis.velocity, axis.target, seconds)
      axis.position = next.position
      axis.velocity = next.velocity
    }
    if (axes.every(axis => Math.abs(axis.position - axis.target) < positionThreshold && Math.abs(axis.velocity) < velocityThreshold)) return snap()
    paint()
    frame = requestAnimationFrame(tick)
  }
  function settle(immediate: boolean) {
    if (immediate) snap()
    else if (!frame) {
      lastTime = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
  return { settle, snap, stop, get running() { return Boolean(frame) } }
}
