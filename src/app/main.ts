import { t } from '../shared/i18n'
import { createApp } from 'vue'
import './style.css'
import { initializeLocale } from '../shared/i18n'
import App from './App.vue'
import { initializeSizePreferences } from '../features/settings/appearance/displaySizePreference'
import { applyTheme, readCachedTheme } from '../features/settings/appearance/theme'
import { acquireWindowLease, type WindowLease } from './session/windowLease'
import { listenForWindowTakeover, takeOverWindowLease, type OfferWindowLease } from './session/windowTakeover'
import { initializeDeviceConnection, useDeviceConnection } from '../features/sync/useDeviceConnection'
import { createAuthorizationReturnLoading } from '../features/sync/authorizationReturnLoading'
import { hasOneDriveRedirect } from '../features/sync/providers'
import { listenForPwaLaunch } from '../features/launch/pwaLaunch'
import { offlineReadiness } from '../features/offline/offlineReadiness'

// 挂载前先应用缓存主题，避免等待数据库初始化时闪回默认配色。
initializeLocale()
applyTheme(readCachedTheme())
initializeSizePreferences()

// 网页租约覆盖整个工作区生命周期，不能在挂载完成时释放。
let sessionLease: WindowLease | null = null
// 已安装 PWA 的授权回调可能落在另一窗口；处理登录只更新本机网盘连接。
// 因而先启动回调处理再争取数据库锁，未获锁的窗口也能完成授权。
const baseUrl = import.meta.env.BASE_URL
const basePath = baseUrl.length > 1 ? baseUrl.replace(/\/$/, '') : baseUrl
const workspacePage =
  location.pathname === baseUrl ||
  location.pathname === basePath ||
  location.pathname === `${baseUrl}index.html`
if (workspacePage) listenForPwaLaunch(window, url => { void initializeDeviceConnection(true, url) })
const returnedFromLogin = workspacePage && hasOneDriveRedirect()
const deviceConnectionReady = workspacePage ? initializeDeviceConnection(returnedFromLogin) : Promise.resolve()

type StartupAction = 'retry' | 'takeover'

function createStartupNotice(onAction: (action: StartupAction) => Promise<void>) {
  const panel = document.createElement('main')
  panel.className = 'app-shell startup-notice'
  panel.setAttribute('aria-labelledby', 'startup-title')
  const heading = document.createElement('h1')
  heading.id = 'startup-title'
  heading.tabIndex = -1
  const message = document.createElement('p')
  message.setAttribute('role', 'status')
  const result = document.createElement('span')
  result.className = 'tw:text-label tw:text-muted'
  result.setAttribute('role', 'status')
  let pending = false

  function actionButton(action: StartupAction, label: string) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.addEventListener('click', async () => {
      if (pending) return
      pending = true
      retry.setAttribute('aria-disabled', 'true')
      takeover.setAttribute('aria-disabled', 'true')
      button.setAttribute('aria-busy', 'true')
      if (action === 'takeover') result.textContent = t('正在等待另一窗口交接…')
      try { await onAction(action) }
      finally {
        pending = false
        retry.removeAttribute('aria-disabled')
        takeover.removeAttribute('aria-disabled')
        button.removeAttribute('aria-busy')
      }
    })
    return button
  }

  const retry = actionButton('retry', t('重试'))
  retry.className = 'button button-primary'
  const takeover = actionButton('takeover', t('在此窗口接管'))
  takeover.className = 'button button-secondary'
  const actions = document.createElement('div')
  actions.className = 'tw:flex tw:flex-wrap tw:items-center tw:gap-sm tw:mt-lg'
  actions.append(retry, result)
  panel.append(heading, message, actions)

  return {
    panel,
    heading,
    update(title: string, detail: string, allowTakeover: boolean, feedback: string) {
      if (heading.textContent !== title) heading.textContent = title
      if (message.textContent !== detail) message.textContent = detail
      if (allowTakeover && !takeover.parentNode) actions.insertBefore(takeover, result)
      else if (!allowTakeover && takeover.parentNode) {
        const hadFocus = document.activeElement === takeover
        takeover.remove()
        if (hadFocus) retry.focus()
      }
      result.textContent = feedback
    },
  }
}

let notice: ReturnType<typeof createStartupNotice> | null = null
let workspace: InstanceType<typeof App> | null = null
let parkedRoot: HTMLElement | null = null
let stopListening: (() => void) | undefined

function showStartupMessage(title: string, detail: string, allowTakeover = false, feedback = '') {
  const root = document.querySelector<HTMLElement>('#app')!
  notice ??= createStartupNotice(startWorkspace)
  notice.update(title, detail, allowTakeover, feedback)
  if (notice.panel.parentNode !== root) {
    root.replaceChildren(notice.panel)
    notice.heading.focus({ preventScroll: true })
  }
}

async function yieldWorkspace(offer: OfferWindowLease) {
  if (!workspace || !sessionLease) return
  const root = document.querySelector<HTMLElement>('#app')!
  const wasInert = root.inert
  root.inert = true
  try {
    if (!await workspace.prepareWindowHandoff()) return false
    const claimed = await offer(() => {
      sessionLease!.release()
      sessionLease = null
    })
    if (!claimed) {
      // A requester can leave while writes are draining, or after release but before it obtains the lock.
      sessionLease ??= await acquireWindowLease().catch(() => null)
      if (sessionLease) {
        await workspace.resumeWindowWorkspace()
        return true
      }
    }
    // Keep this tab's forms mounted while the other window owns persistence.
    const placeholder = document.createElement('div')
    placeholder.id = root.id
    root.replaceWith(placeholder)
    parkedRoot = root
    stopListening?.()
    showStartupMessage(t('此窗口已暂停'), claimed
      ? t('工作区已交给另一窗口。要在这里继续使用，请重试。')
      : t('请重试。'))
    return true
  } finally {
    root.inert = wasInert
  }
}

async function startWorkspace(action?: StartupAction) {
  let root = document.querySelector<HTMLElement>('#app')!
  try {
    if (!action) {
      if (returnedFromLogin) {
        root.replaceChildren(createAuthorizationReturnLoading(document))
      } else {
        const startup = document.createElement('p')
        startup.textContent = t('正在打开 ToDou…')
        startup.setAttribute('role', 'status')
        root.replaceChildren(startup)
      }
    }
    sessionLease = action === 'takeover' ? await takeOverWindowLease() : await acquireWindowLease()
    if (!sessionLease) {
      const feedback = action === 'takeover'
        ? t('另一窗口未完成交接。请稍后重试。若它一直无响应，请重启浏览器后再打开 ToDou。')
        : action === 'retry' ? t('另一窗口仍未关闭。') : ''
      if (returnedFromLogin) {
        // 只有未取得锁的回调窗口等待连接验证，不阻塞主窗口编辑本地数据库。
        await deviceConnectionReady
        showStartupMessage(useDeviceConnection().message.value, t('请返回已经打开的 ToDou 窗口，在设置中查看网盘连接。'), Boolean(action), feedback)
      } else {
        showStartupMessage(t('ToDou 正在另一窗口使用'),
          action ? t('接管后，另一窗口会暂停编辑、同步和提醒。') : t('请关闭另一窗口后重试。找不到它时，也可以先重试，再在这里接管。'),
          Boolean(action), feedback)
      }
      return
    }
    // 持锁窗口无需等待远端连接验证；挂载后由工作区初始化本地数据和提醒。
    if (parkedRoot && workspace) {
      root.replaceWith(parkedRoot)
      root = parkedRoot
      parkedRoot = null
      root.inert = true
      try { await workspace.resumeWindowWorkspace() }
      finally { root.inert = false }
    } else {
      workspace = createApp(App, { returnedFromLogin }).mount(root) as InstanceType<typeof App>
    }
    notice = null
    stopListening = listenForWindowTakeover(yieldWorkspace)
    if (action) root.querySelector<HTMLElement>('#todou-main-content')?.focus({ preventScroll: true })
  } catch (error) {
    stopListening?.()
    sessionLease?.release()
    sessionLease = null
    showStartupMessage(t('暂时无法打开 ToDou'), error instanceof Error ? error.message : t('请重试。'))
  }
}

if (workspacePage) void startWorkspace()
else location.replace(`${baseUrl}404.html`)

if (workspacePage) {
  if (document.readyState === 'complete') void offlineReadiness.start()
  else window.addEventListener('load', () => { void offlineReadiness.start() }, { once: true })
}

