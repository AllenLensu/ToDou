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
