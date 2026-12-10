import { BrowserWindow, session } from 'electron'
import { randomUUID } from 'node:crypto'
import type { AttentionKind, EngineStatus } from '../../shared/contracts'
import { AppError } from '../../shared/errors'
import { quietMediaScript } from './page-media'
import { buildPageScript, serializeForScript, type Operation } from './page-request'
import { pageStateScript, type PageState } from './page-state'
import {
  parseActionResponse,
  parseCollectFoldersPage,
  parseCollectionPage,
  parseIdentity,
  parseLikedPage,
  parseMediaDetail,
  parsePostsPage,
  parseResponse
} from './parse'
import { logEvent } from '../diagnostics'

const DOUYIN_ALLOWED_HOSTS = ['douyin.com', 'bytedance.com', 'snssdk.com', 'toutiao.com']
const AUTH_COOKIE_NAMES = new Set(['sessionid', 'sessionid_ss', 'sid_guard', 'uid_tt', 'uid_tt_ss'])
const guardedSessions = new WeakSet<Electron.Session>()

function isAllowedPage(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      DOUYIN_ALLOWED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))
    )
  } catch {
    return false
  }
}

type PageReply = { id?: unknown; error?: unknown; body?: unknown; status?: unknown }

export interface EngineRequestOptions {
  allowEmpty?: boolean
  skipPageStateCheck?: boolean
  method?: 'GET' | 'POST'
  body?: Record<string, string>
  csrf?: boolean
}

export interface EngineAttentionEvent {
  type: 'auth-cookie-changed' | 'required' | 'closed'
  accountId: string
  kind?: AttentionKind
}

export class DouyinEngine {
  private window: BrowserWindow | null = null
  private accountId: string | null = null
  private status: EngineStatus = 'stopped'
  private documentCommitted = false
  private generation = 0
  private requestGeneration: number | null = null
  private starting: Promise<BrowserWindow> | null = null
  private cancelStart: ((reason?: AppError) => void) | null = null
  private cancelRequest: ((reason?: AppError) => void) | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private monitorTimer: ReturnType<typeof setTimeout> | null = null
  private interaction: AttentionKind | null = null
  private challengeSeen = false
  private activeQueue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly onStatusChanged: (status: EngineStatus) => void,
    private readonly onAttention: (event: EngineAttentionEvent) => void,
    private readonly getParentWindow: () => BrowserWindow | null
  ) {}

  getStatus(): EngineStatus {
    return this.status
  }

  getActiveAccountId(): string | null {
    return this.accountId
  }

  private updateStatus(status: EngineStatus): void {
    if (this.status === status) return
    this.status = status
    this.onStatusChanged(status)
  }

  private getPartition(accountId: string): Electron.Session {
    const part = session.fromPartition(`persist:dfc-${accountId}`)
    if (!guardedSessions.has(part)) {
      part.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))
      part.setPermissionCheckHandler(() => false)
      part.on('will-download', (event) => event.preventDefault())
      guardedSessions.add(part)
    }
    return part
  }

  private disarmIdle(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private armIdle(): void {
    this.disarmIdle()
    this.idleTimer = setTimeout(() => {
      if (this.window && !this.window.isVisible()) {
        this.release(false)
      }
    }, 180_000)
    this.idleTimer.unref()
  }

  private async executeInPage<T = unknown>(win: BrowserWindow, code: string): Promise<T> {
    return (await win.webContents.mainFrame.executeJavaScript(code)) as T
  }

  async pageState(accountId: string): Promise<PageState> {
    const win = this.window
    const gen = this.generation
    if (
      !win ||
      win.isDestroyed() ||
      !this.documentCommitted ||
      this.accountId !== accountId ||
      !isAllowedPage(win.webContents.getURL())
    ) {
      return { ready: false, captcha: false }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await Promise.race([
        this.executeInPage<Partial<PageState> | null>(win, pageStateScript),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 1500)
        })
      ])
      if (this.window !== win || this.generation !== gen || this.accountId !== accountId) {
        return { ready: false, captcha: false }
      }
      return { ready: result?.ready === true, captcha: result?.captcha === true }
    } catch {
      return { ready: false, captcha: false }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  private startChallengeWatch(win: BrowserWindow, accountId: string): void {
    if (this.monitorTimer) clearTimeout(this.monitorTimer)
    this.monitorTimer = setTimeout(async () => {
      this.monitorTimer = null
      const state = await this.pageState(accountId)
      if (this.window !== win || win.isDestroyed()) return
      if (state.ready && state.captcha && !this.challengeSeen) {
        this.challengeSeen = true
        this.cancelRequest?.(
          new AppError('VERIFICATION_REQUIRED', '检测到安全验证，已保留断点，请在抖音窗口完成验证。')
        )
        this.onAttention({ type: 'required', accountId, kind: 'verification' })
      } else if (state.ready && !state.captcha) {
        this.challengeSeen = false
      }
      this.startChallengeWatch(win, accountId)
    }, 1200)
    this.monitorTimer.unref()
  }

  async ensure(accountId: string): Promise<BrowserWindow> {
    this.disarmIdle()
    if (this.accountId !== accountId) {
      this.release(false)
    }
    if (this.starting) return this.starting
    if (this.window && !this.window.isDestroyed() && this.status !== 'failed') {
      return this.window
    }
    if (this.window) this.release(false)

    this.accountId = accountId
    const partition = this.getPartition(accountId)
    const parent = this.getParentWindow()

    const win = new BrowserWindow({
      width: 1100,
      height: 780,
      show: false,
      title: '抖音登录与安全验证 — Douyin Favourite Checker',
      ...(parent ? { parent } : {}),
      webPreferences: {
        session: partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webgl: false,
        backgroundThrottling: false,
        autoplayPolicy: 'user-gesture-required'
      }
    })

    this.window = win
    this.documentCommitted = false

    const fail = (error: AppError) => {
      if (this.window !== win) return
      this.documentCommitted = false
      this.updateStatus('failed')
      logEvent('warn', 'engine', `Douyin page failure: ${error.code} - ${error.message}`)
      this.cancelStart?.(error)
      this.cancelRequest?.(error)
    }

    const seenCookies = new Map<string, string>()
    const onCookieChanged = (
      _event: Electron.Event,
      cookie: Electron.Cookie,
      _cause: string,
      removed: boolean
    ) => {
      if (
        this.window !== win ||
        removed ||
        !AUTH_COOKIE_NAMES.has(cookie.name) ||
        !/(^|\.)douyin\.com$/.test((cookie.domain ?? '').replace(/^\./, ''))
      ) {
        return
      }
      if (seenCookies.get(cookie.name) === cookie.value) return
      seenCookies.set(cookie.name, cookie.value)
      if (this.interaction === 'login') {
        this.onAttention({ type: 'auth-cookie-changed', accountId })
      }
    }

    partition.cookies.on('changed', onCookieChanged)
    win.once('closed', () => {
      partition.cookies.removeListener('changed', onCookieChanged)
      seenCookies.clear()
    })

    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (event, url) => {
      if (!isAllowedPage(url)) event.preventDefault()
    })
    win.webContents.on('will-redirect', (event, url) => {
      if (!isAllowedPage(url)) event.preventDefault()
    })
    win.webContents.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
      if (isMainFrame && !inPlace) {
        this.documentCommitted = false
        this.generation++
        if (this.requestGeneration !== null) {
          this.cancelRequest?.(new AppError('PAGE_CHANGED', '抖音页面发生跳转，当前请求已取消'))
        }
      }
    })
    win.webContents.on('did-navigate', (_event, url, responseCode) => {
      if (this.window !== win) return
      if (responseCode >= 500) {
        fail(new AppError('BROWSER_NOT_READY', `抖音页面加载失败（HTTP ${responseCode}）`))
        return
      }
      this.documentCommitted = isAllowedPage(url)
    })
    win.webContents.on('dom-ready', () => {
      if (this.window !== win || !this.documentCommitted) return
      if (this.status === 'failed') {
        this.updateStatus(win.isVisible() ? 'visible' : 'ready')
        this.startChallengeWatch(win, accountId)
      }
      void this.executeInPage(win, quietMediaScript).catch(() => {})
    })
    win.webContents.on('did-fail-load', (_event, code, desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return
      fail(new AppError('BROWSER_NOT_READY', `抖音页面加载失败（${desc} / ${code}）`))
    })
    win.webContents.on('render-process-gone', (_event, details) => {
      fail(new AppError('BROWSER_CRASHED', `抖音页面渲染进程意外结束（${details.reason}）`))
    })
    win.on('close', (event) => {
      event.preventDefault()
      if (this.window === win && this.starting) {
        this.release(true)
        return
      }
      win.hide()
      this.interaction = null
      this.onAttention({ type: 'closed', accountId })
      if (this.status !== 'failed') {
        this.updateStatus('ready')
      }
      this.armIdle()
    })

    this.updateStatus('starting')
    this.starting = (async () => {
      let timeout: ReturnType<typeof setTimeout> | undefined
      let onDomReady = () => {}
      let onLoaded = () => {}
      try {
        const cancelled = new Promise<never>((_resolve, reject) => {
          this.cancelStart = (reason = new AppError('CANCELLED', '抖音窗口初始化已取消')) => reject(reason)
        })
        const documentReady = new Promise<void>((resolve) => {
          onLoaded = () => {
            if (
              this.window === win &&
              !win.isDestroyed() &&
              this.documentCommitted &&
              isAllowedPage(win.webContents.getURL())
            ) {
              resolve()
            }
          }
          onDomReady = () => {
            if (this.interaction) onLoaded()
          }
          win.webContents.on('dom-ready', onDomReady)
          win.webContents.on('did-finish-load', onLoaded)
        })

        await Promise.race([
          cancelled,
          documentReady,
          win
            .loadURL('https://www.douyin.com/user/self?showTab=like')
            .then(() => documentReady)
            .catch((error) => {
              if (error?.code === 'ERR_ABORTED' || error?.errno === -3) return documentReady
              throw error
            }),
          new Promise<never>((_resolve, reject) => {
            timeout = setTimeout(
              () => reject(new AppError('BROWSER_NOT_READY', '抖音页面加载超时，请检查网络连接')),
              35_000
            )
          })
        ])

        if (win.isDestroyed() || this.window !== win) {
          throw new AppError('CANCELLED', '页面初始化已取消')
        }
        this.updateStatus(win.isVisible() ? 'visible' : 'ready')
        this.startChallengeWatch(win, accountId)
        this.armIdle()
        return win
      } catch (error) {
        if (this.window === win) this.updateStatus('failed')
        if (error instanceof AppError) throw error
        throw new AppError('BROWSER_NOT_READY', '抖音页面未能就绪，请检查网络后重试')
      } finally {
        if (timeout) clearTimeout(timeout)
        if (!win.isDestroyed()) {
          win.webContents.removeListener('dom-ready', onDomReady)
          win.webContents.removeListener('did-finish-load', onLoaded)
        }
        if (this.window === win) {
          this.starting = null
          this.cancelStart = null
        }
      }
    })()

    return this.starting
  }

  async show(accountId: string, kind: AttentionKind = 'login'): Promise<void> {
    this.interaction = kind
    const readyPromise = this.ensure(accountId)
    if (this.window && !this.window.isDestroyed()) {
      this.window.show()
      this.window.focus()
      this.updateStatus('visible')
    }
    await readyPromise
    if (this.window && !this.window.isDestroyed()) {
      this.window.show()
      this.window.focus()
      this.updateStatus('visible')
    }
  }

  hide(accountId: string): void {
    if (this.accountId !== accountId || !this.window || this.window.isDestroyed()) return
    this.interaction = null
    void this.executeInPage(this.window, quietMediaScript).catch(() => {})
    this.window.hide()
    if (this.status !== 'failed') this.updateStatus('ready')
    this.armIdle()
  }

  request(
    accountId: string,
    operation: Operation,
    parameters: Record<string, string> = {},
    options: EngineRequestOptions = {}
  ): Promise<Record<string, any>> {
    const task = this.activeQueue.then(() => this.performRequest(accountId, operation, parameters, options))
    this.activeQueue = task.catch(() => undefined)
    return task
  }

  private async performRequest(
    accountId: string,
    operation: Operation,
    parameters: Record<string, string>,
    options: EngineRequestOptions
  ): Promise<Record<string, any>> {
    const id = randomUUID()
    const timeoutMs = 15_000
    let win: BrowserWindow | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const cancelled = new Promise<never>((_resolve, reject) => {
      this.cancelRequest = (reason = new AppError('CANCELLED', '请求已停止，断点未推进')) => {
        if (win && !win.isDestroyed()) {
          void this.executeInPage(
            win,
            `globalThis.__dfcRequests?.get(${serializeForScript(id)})?.abort()`
          ).catch(() => {})
        }
        reject(reason)
      }
    })

    let gen: number | null = null
    try {
      win = await Promise.race([this.ensure(accountId), cancelled])
      const canSkipScan =
        options.skipPageStateCheck === true &&
        this.documentCommitted &&
        !this.challengeSeen &&
        isAllowedPage(win.webContents.getURL())
      if (!canSkipScan) {
        const before = await this.pageState(accountId)
        if (!before.ready) {
          throw new AppError('BROWSER_NOT_READY', '抖音页面尚未就绪，请稍候重试')
        }
        if (before.captcha) {
          this.onAttention({ type: 'required', accountId, kind: 'verification' })
          throw new AppError('VERIFICATION_REQUIRED', '检测到安全验证，请在抖音窗口完成后继续')
        }
      }

      this.disarmIdle()
      gen = this.generation
      this.requestGeneration = gen

      timer = setTimeout(() => {
        this.cancelRequest?.(new AppError('TIMEOUT', '接口请求超时，请检查网络或安全验证'))
      }, timeoutMs + 1500)

      const reply = await Promise.race([
        this.executeInPage<PageReply>(
          win,
          buildPageScript({
            id,
            operation,
            parameters,
            body: options.body,
            method: options.method,
            csrf: options.csrf,
            timeout: timeoutMs
          })
        ),
        cancelled
      ])

      if (this.window !== win || this.accountId !== accountId) {
        throw new AppError('CANCELLED', '页面或账号已切换')
      }
      if (gen !== this.generation) {
        throw new AppError('PAGE_CHANGED', '抖音页面发生跳转，请重试')
      }
      if (!reply || reply.id !== id) {
        throw new AppError('INVALID_RESPONSE', '请求关联校验失败')
      }
      if (reply.error === 'TOO_LARGE') {
        throw new AppError('INVALID_RESPONSE', '接口响应过大')
      }
      if (reply.error) {
        throw new AppError(
          reply.error === 'TIMEOUT' ? 'TIMEOUT' : 'NETWORK_ERROR',
          reply.error === 'TIMEOUT' ? '接口请求超时' : '网络请求失败，请检查网络连接'
        )
      }
      if (typeof reply.body !== 'string' || typeof reply.status !== 'number') {
        throw new AppError('INVALID_RESPONSE', '接口响应格式无效')
      }

      const data = parseResponse(reply.body, reply.status, {
        operation,
        workId: parameters.aweme_id ?? options.body?.aweme_id
      })

      if (operation === 'self') parseIdentity(data)
      if (operation === 'likes') parseLikedPage(data, { allowEmpty: options.allowEmpty ?? true })
      if (operation === 'posts') parsePostsPage(data, { allowEmpty: options.allowEmpty ?? true })
      if (operation === 'collections' || operation === 'collectFolderVideos') {
        parseCollectionPage(data, { allowEmpty: options.allowEmpty ?? true, operation })
      }
      if (operation === 'collectFolders') parseCollectFoldersPage(data)
      if (operation === 'unlike' || operation === 'uncollect') parseActionResponse(data, operation)
      if (operation === 'detail' && parameters.aweme_id) parseMediaDetail(data, parameters.aweme_id)

      if (!canSkipScan) {
        const after = await this.pageState(accountId)
        if (after.captcha) {
          this.onAttention({ type: 'required', accountId, kind: 'verification' })
          throw new AppError('VERIFICATION_REQUIRED', '检测到安全验证，请在抖音窗口完成验证后继续')
        }
      }

      return data
    } catch (caught) {
      let failure = caught
      if (
        failure instanceof AppError &&
        !['CANCELLED', 'BROWSER_CRASHED', 'PAGE_CHANGED', 'VERIFICATION_REQUIRED'].includes(
          failure.code
        )
      ) {
        const state = await this.pageState(accountId).catch(() => ({ ready: false, captcha: false }))
        if (state.captcha) {
          failure = new AppError('VERIFICATION_REQUIRED', '检测到安全验证，请在抖音窗口完成验证后继续')
        }
      }
      if (
        failure instanceof AppError &&
        ['AUTH_REQUIRED', 'VERIFICATION_REQUIRED'].includes(failure.code)
      ) {
        this.onAttention({
          type: 'required',
          accountId,
          kind: failure.code === 'AUTH_REQUIRED' ? 'login' : 'verification'
        })
      }
      throw failure
    } finally {
      if (timer) clearTimeout(timer)
      this.cancelRequest = null
      this.requestGeneration = null
      this.armIdle()
    }
  }

  cancel(): void {
    this.cancelRequest?.()
  }

  release(notify = true): void {
    this.disarmIdle()
    this.cancel()
    this.cancelStart?.()
    this.cancelStart = null
    this.generation++
    if (this.monitorTimer) {
      clearTimeout(this.monitorTimer)
      this.monitorTimer = null
    }
    const win = this.window
    const accountId = this.accountId
    this.interaction = null
    this.challengeSeen = false
    this.window = null
    this.documentCommitted = false
    this.starting = null
    this.accountId = null
    if (win && !win.isDestroyed()) {
      win.destroy()
    }
    if (accountId && notify) {
      this.onAttention({ type: 'closed', accountId })
    }
    this.updateStatus('stopped')
  }

  async logout(accountId: string): Promise<void> {
    if (this.accountId === accountId) {
      this.release(false)
    }
    const part = this.getPartition(accountId)
    await part.clearStorageData()
    await part.clearAuthCache()
  }

  async purgeSession(accountId: string): Promise<void> {
    if (this.accountId === accountId) {
      this.release(false)
    }
    const part = this.getPartition(accountId)
    await part.closeAllConnections()
    await part.clearStorageData()
    await part.clearAuthCache()
    await part.clearCache()
    await part.clearCodeCaches({})
    part.flushStorageData()
  }
}
