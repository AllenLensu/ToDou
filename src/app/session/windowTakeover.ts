import { acquireWindowLease, DATABASE_WINDOW_LOCK, type WindowLease } from './windowLease'
import { newId } from '../../shared/database/transform'

const channelName = DATABASE_WINDOW_LOCK + '.takeover'
const responseWindow = 8000
const waitForRetry = () => new Promise<void>(resolve => setTimeout(resolve, 250))

function openChannel() {
  try { return new BroadcastChannel(channelName) } catch { return null }
}

/** Release only for a live request, then wait for the requester to acquire the actual lease. */
export type OfferWindowLease = (release: () => void) => Promise<boolean>

/** Install this receiver only for the lifetime of an acquired workspace lease. */
export function listenForWindowTakeover(onRequest: (offer: OfferWindowLease) => boolean | void | Promise<boolean | void>): () => void {
  const channel = openChannel()
  if (!channel) return () => {}
  let responding = false
  let listening = true
  channel.onmessage = async ({ data }) => {
    if (responding || data?.type !== 'yield' || typeof data.id !== 'string' || !Number.isFinite(data.until) || data.until <= Date.now()) return
    responding = true
    const until = Math.min(data.until, Date.now() + responseWindow)
    const contenders = new Set<string>([data.id])
    let finishOffer: ((claimed: boolean) => void) | undefined
    function receiveReply(event: MessageEvent) {
      const reply = event.data
      if (!reply || typeof reply.id !== 'string') return
      if (reply.type === 'yield' && reply.until > Date.now()) contenders.add(reply.id)
      if (!contenders.has(reply.id)) return
      if (reply.type === 'claimed') finishOffer?.(true)
      if (reply.type === 'withdraw') {
        contenders.delete(reply.id)
        if (!contenders.size) finishOffer?.(false)
      }
    }
    channel.addEventListener('message', receiveReply)
    const offer: OfferWindowLease = async release => {
      const remaining = until - Date.now()
      if (!listening || !contenders.size || remaining <= 0) return false
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        return await new Promise<boolean>(resolve => {
          finishOffer = resolve
          timer = setTimeout(() => resolve(false), remaining)
          release()
        })
      } finally {
        clearTimeout(timer)
        finishOffer = undefined
      }
    }
    try {
      while (listening && contenders.size && Date.now() < until) {
        if (await onRequest(offer) !== false) break
        await waitForRetry()
      }
    } catch {
      // An unexpected shutdown failure leaves the lease with the owner for the next explicit request.
    } finally {
      channel.removeEventListener('message', receiveReply)
      responding = false
    }
  }
  return () => { listening = false; channel.close() }
}

/** Notify the present owner once. Both Web Locks and the IndexedDB fallback still arbitrate every opening. */
export async function takeOverWindowLease(): Promise<WindowLease | null> {
  const channel = openChannel()
  if (!channel) return acquireWindowLease()
  const until = Date.now() + responseWindow
  const id = newId()
  function notify(type: 'yield' | 'withdraw' | 'claimed') {
    try { channel!.postMessage({ type, id, until }) } catch { /* The actual lock remains authoritative. */ }
  }
  let claimed = false
  let expired = false
  let timer: ReturnType<typeof setTimeout>
  let withdraw: () => void
  const timeout = new Promise<null>(resolve => {
    withdraw = () => {
      if (expired) return
      expired = true
      notify('withdraw')
      resolve(null)
    }
    timer = setTimeout(withdraw, responseWindow)
  })
  const acquire = async () => {
    while (!expired && Date.now() < until) {
      const lease = await acquireWindowLease()
      // A suspended page or IndexedDB worker may finish after the request has timed out.
      if (expired || Date.now() >= until) { lease?.release(); return null }
      if (lease) return lease
      await waitForRetry()
    }
    return null
  }
  const page = typeof window === 'undefined' ? undefined : window
  page?.addEventListener('pagehide', withdraw!, { once: true })
  try {
    notify('yield')
    const lease = await Promise.race([acquire(), timeout])
    if (lease) { claimed = true; notify('claimed') }
    return lease
  } finally {
    if (!claimed) withdraw!()
    clearTimeout(timer!)
    page?.removeEventListener('pagehide', withdraw!)
    channel.close()
  }
}
