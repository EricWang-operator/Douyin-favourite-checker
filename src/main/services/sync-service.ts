import type { Account, SyncMode, SyncSpeed, SyncState } from '../../shared/contracts'
import { AppError, toAppError } from '../../shared/errors'
import { estimatePageLikedTimestamps } from '../douyin/cursor-time'
import type { DouyinEngine } from '../douyin/engine'
import { parseIdentity, parseLikedPage } from '../douyin/parse'
import type { StorageClient } from '../storage/client'
import { logEvent } from '../diagnostics'

export interface SyncTiming {
  pageSize: number
  minIntervalMs: number
  maxIntervalMs: number
  cooldownMs: number
  pagesPerSegment: number
  retryBaseMs: number
}

export const SYNC_SPEED_PRESETS: Record<SyncSpeed, SyncTiming> = {
  fast: {
    pageSize: 36,
    minIntervalMs: 220,
    maxIntervalMs: 380,
    cooldownMs: 2000,
    pagesPerSegment: 180,
    retryBaseMs: 2000
  },
  balanced: {
    pageSize: 36,
    minIntervalMs: 650,
    maxIntervalMs: 950,
    cooldownMs: 2000,
    pagesPerSegment: 120,
    retryBaseMs: 2500
  },
  safe: {
    pageSize: 20,
    minIntervalMs: 1300,
    maxIntervalMs: 1900,
    cooldownMs: 3000,
    pagesPerSegment: 60,
    retryBaseMs: 3000
  }
}

export const DEFAULT_SYNC_TIMING: SyncTiming = SYNC_SPEED_PRESETS.fast

export interface SyncDependencies {
  db: Pick<StorageClient, 'call'>
  engine: Pick<DouyinEngine, 'request' | 'cancel' | 'release' | 'getStatus'>
  onStateChanged: (state: SyncState) => void
  onCoversQueued?: () => void
  onRunningChanged?: (running: boolean) => void
  getSpeed?: () => SyncSpeed
  timing?: SyncTiming
}

const RETRYABLE_CODES = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'BROWSER_NOT_READY',
  'EMPTY_RESPONSE',
  'RATE_LIMITED'
])
const THROTTLE_CODES = new Set(['RATE_LIMITED', 'EMPTY_RESPONSE', 'UPSTREAM_RISK_CONTROL'])
const ATTENTION_CODES = new Set(['AUTH_REQUIRED', 'VERIFICATION_REQUIRED'])

export class SyncService {
  private controller: AbortController | null = null
  private activePromise: Promise<void> | null = null
  private currentAccountId: string | null = null

  constructor(private readonly deps: SyncDependencies) {}

  isRunning(): boolean {
    return this.activePromise !== null
  }

  getActiveAccountId(): string | null {
    return this.currentAccountId
  }

  private resolveTiming(): SyncTiming {
    if (this.deps.timing) return this.deps.timing
    const speed = this.deps.getSpeed?.() ?? 'fast'
    return SYNC_SPEED_PRESETS[speed] ?? DEFAULT_SYNC_TIMING
  }

  private randomIntervalMs(timing: SyncTiming, multiplier: number): number {
    const min = timing.minIntervalMs * multiplier
    const max = timing.maxIntervalMs * multiplier
    if (max <= min) return Math.round(min)
    return Math.floor(min + Math.random() * (max - min))
  }

  private async wait(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted || ms <= 0) return
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        signal.removeEventListener('abort', done)
        resolve()
      }
      const timer = setTimeout(done, ms)
      signal.addEventListener('abort', done, { once: true })
    })
  }

  async start(accountId: string, mode: SyncMode): Promise<SyncState> {
    if (this.activePromise) {
      throw new AppError('BUSY', '已有同步任务正在运行，请先暂停或停止当前任务')
    }

    const existing = await this.deps.db.call('getSyncState', accountId)
    const startCursor = mode === 'history' ? existing.tailCursor || '0' : '0'
    if (mode === 'history' && existing.historyDone) {
      const doneState = await this.deps.db.call('updateSyncState', accountId, {
        mode: 'history',
        status: 'completed',
        message: '全部历史点赞已同步完成',
        errorCode: null
      })
      this.deps.onStateChanged(doneState)
      return doneState
    }

    const runningState = await this.deps.db.call('updateSyncState', accountId, {
      mode,
      status: 'running',
      sessionPages: 0,
      sessionNewItems: 0,
      message: mode === 'head' ? '正在检查最新点赞...' : '正在从断点继续同步历史点赞...',
      errorCode: null
    })

    this.deps.onStateChanged(runningState)
    this.deps.onRunningChanged?.(true)
    this.currentAccountId = accountId
    const controller = new AbortController()
    this.controller = controller

    this.activePromise = this.runLoop(accountId, mode, startCursor, controller.signal).finally(() => {
      this.activePromise = null
      this.controller = null
      this.currentAccountId = null
      this.deps.onRunningChanged?.(false)
    })

    return runningState
  }

  async pause(accountId?: string): Promise<SyncState | null> {
    const targetId = accountId ?? this.currentAccountId
    if (!targetId) return null

    if (this.activePromise && this.currentAccountId === targetId) {
      this.controller?.abort()
      this.deps.engine.cancel()
      await this.activePromise
    }

    const state = await this.deps.db.call('updateSyncState', targetId, {
      status: 'paused',
      message: '已暂停同步，断点进度已保存'
    })
    this.deps.onStateChanged(state)
    return state
  }

  async stop(accountId?: string): Promise<SyncState | null> {
    const targetId = accountId ?? this.currentAccountId
    if (!targetId) return null

    if (this.activePromise && this.currentAccountId === targetId) {
      this.controller?.abort()
      this.deps.engine.cancel()
      await this.activePromise
    }

    const state = await this.deps.db.call('updateSyncState', targetId, {
      status: 'idle',
      message: '已停止同步'
    })
    this.deps.onStateChanged(state)
    return state
  }

  private async ensureAccountIdentity(accountId: string): Promise<Account> {
    const existing = await this.deps.db.call('getAccount', accountId)
    if (existing?.secUid) return existing

    const raw = await this.deps.engine.request(accountId, 'self')
    const identity = parseIdentity(raw)
    return await this.deps.db.call('updateAccountIdentity', accountId, identity)
  }

  private async runLoop(
    accountId: string,
    mode: SyncMode,
    initialCursor: string,
    signal: AbortSignal
  ): Promise<void> {
    const generation = await this.deps.db.call('getNextGeneration', accountId, mode)
    let cursor = initialCursor
    let position = 0
    let sessionPages = 0
    let sessionNewItems = 0
    let sessionFetchedItems = 0
    let segmentPages = 0
    let cleanStreak = 0
    let slowdownMultiplier = 1
    let retries = 0
    let consecutiveEmptyProbes = 0
    let lastEndConfirmKey: string | null = null
    const startedAt = Date.now()

    try {
      const account = await this.ensureAccountIdentity(accountId)
      const secUid = account.secUid!

      while (!signal.aborted) {
        const timing = this.resolveTiming()

        if (segmentPages >= timing.pagesPerSegment) {
          logEvent('info', 'sync', `Cooldown pause after ${segmentPages} pages`)
          await this.wait(timing.cooldownMs, signal)
          if (signal.aborted) break
          segmentPages = 0
        }

        try {
          const raw = await this.deps.engine.request(
            accountId,
            'likes',
            {
              sec_user_id: secUid,
              max_cursor: cursor,
              min_cursor: '0',
              count: String(timing.pageSize),
              publish_video_strategy_type: '2',
              pc_client_type: '1'
            },
            { allowEmpty: true, skipPageStateCheck: true }
          )
          if (signal.aborted) break

          const page = parseLikedPage(raw, { allowEmpty: true })
          retries = 0
          cleanStreak++
          if (cleanStreak >= 25 && slowdownMultiplier > 1) {
            slowdownMultiplier = Math.max(1, slowdownMultiplier / 2)
            cleanStreak = 0
          }

          // Handle empty page while hasMore=true (Douyin occasionally returns empty cursor hops)
          if (page.items.length === 0 && page.hasMore) {
            consecutiveEmptyProbes++
            if (consecutiveEmptyProbes > 3) {
              throw new AppError(
                'EMPTY_PAGE',
                '连续多页未返回作品数据（可能触及平台限制），已保留当前断点。'
              )
            }
            if (page.cursor === cursor) {
              throw new AppError('EMPTY_PAGE', '空页游标未推进，已保留当前断点。')
            }
            cursor = page.cursor
            await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
            continue
          }
          consecutiveEmptyProbes = 0

          // Double-confirm end of list before declaring historyDone=true
          if (!page.hasMore) {
            const confirmKey = `${cursor}:${page.items.length}`
            if (lastEndConfirmKey !== confirmKey && mode === 'history') {
              lastEndConfirmKey = confirmKey
              const confirmingState = await this.deps.db.call('updateSyncState', accountId, {
                message: '收到列表末尾标记，正在二次确认...'
              })
              this.deps.onStateChanged(confirmingState)
              await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
              continue
            }
          } else {
            lastEndConfirmKey = null
          }

          const estimatedTimes = estimatePageLikedTimestamps({
            requestCursor: cursor,
            nextCursor: page.cursor,
            hasMore: page.hasMore,
            items: page.items
          })

          const saveItems = page.items.map((work, i) => ({
            work,
            approxLikedAt: estimatedTimes[i]?.approxLikedAt ?? work.publishedAt,
            likedAtSource: estimatedTimes[i]?.likedAtSource ?? 'published_fallback'
          }))

          const latestApproxTs =
            saveItems.find((item) => item.approxLikedAt > 0)?.approxLikedAt ?? 0
          const approxYear =
            latestApproxTs > 0 ? new Date(latestApproxTs * 1000).getFullYear() : null

          sessionPages++
          segmentPages++
          sessionFetchedItems += saveItems.length

          const elapsedSec = Math.max(1, (Date.now() - startedAt) / 1000)
          const itemsPerSec = Math.round(sessionFetchedItems / elapsedSec)
          const speedTag = itemsPerSec > 0 ? ` · ${itemsPerSec} 条/秒` : ''
          const estimatedTotal = sessionNewItems + saveItems.length
          const yearLabel = approxYear ? `当前约 ${approxYear} 年 · ` : ''
          const progressMessage = `已同步 ${sessionPages} 页（${yearLabel}本次 +${estimatedTotal} 条${speedTag}）`

          const saved = await this.deps.db.call('saveLikedPage', {
            accountId,
            mode,
            generation,
            startPosition: position,
            nextCursor: page.cursor,
            hasMore: page.hasMore,
            items: saveItems,
            sessionPages,
            sessionNewItems,
            currentApproxYear: approxYear,
            message: progressMessage
          })

          position += saveItems.length
          sessionNewItems += saved.newItemsCount

          // In incremental head mode, stop once an entire page is already archived
          if (mode === 'head' && saved.newItemsCount === 0 && saved.knownItemsCount > 0) {
            const completed = await this.deps.db.call('updateSyncState', accountId, {
              status: 'completed',
              message: `已是最新点赞（本次新增 ${sessionNewItems} 条）`,
              errorCode: null
            })
            this.deps.onStateChanged(completed)
            logEvent('info', 'sync', `Head sync caught up: newItems=${sessionNewItems}`)
            return
          }

          if (!page.hasMore) {
            const completed = await this.deps.db.call('updateSyncState', accountId, {
              status: 'completed',
              historyDone: mode === 'history' ? true : undefined,
              message:
                mode === 'history'
                  ? `历史点赞全部同步完成（共 ${saved.totalItemsCount} 条）`
                  : `最新点赞同步完成（本次新增 ${sessionNewItems} 条）`,
              errorCode: null
            })
            this.deps.onStateChanged(completed)
            logEvent('info', 'sync', `Sync completed (${mode}): total=${saved.totalItemsCount}`)
            return
          }

          if (page.cursor === cursor) {
            throw new AppError('INVALID_RESPONSE', '分页游标未前进，已停止并保留断点')
          }

          cursor = page.cursor
          const yearSuffix = approxYear ? `当前约 ${approxYear} 年，` : ''
          const accurateMsg = `已同步 ${sessionPages} 页（${yearSuffix}累计 ${saved.totalItemsCount} 条${speedTag}）`
          this.deps.onStateChanged({
            ...saved.syncState,
            status: 'running',
            message: accurateMsg
          })

          await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
        } catch (err) {
          if (signal.aborted) return
          const appErr = toAppError(err)
          const timingNow = this.resolveTiming()

          const isAdaptiveThrottle = THROTTLE_CODES.has(appErr.code)
          if (isAdaptiveThrottle) {
            cleanStreak = 0
            slowdownMultiplier = Math.min(4, slowdownMultiplier * 2)
          }

          if ((RETRYABLE_CODES.has(appErr.code) || isAdaptiveThrottle) && retries < 2) {
            retries++
            const backoff = timingNow.retryBaseMs * Math.pow(2, retries - 1)
            logEvent('warn', 'sync', `Retryable error ${appErr.code}, retry #${retries} in ${backoff}ms (slowdown=${slowdownMultiplier}x)`)
            const retryState = await this.deps.db.call('updateSyncState', accountId, {
              message: `${appErr.message}，已自动降速并将在 ${Math.round(backoff / 1000)} 秒后重试 (${retries}/2)...`,
              errorCode: appErr.code
            })
            this.deps.onStateChanged(retryState)
            await this.wait(backoff, signal)
            continue
          }

          const isAttention = ATTENTION_CODES.has(appErr.code)
          const paused = await this.deps.db.call('updateSyncState', accountId, {
            status: isAttention ? 'paused' : 'error',
            message: appErr.message,
            errorCode: appErr.code
          })
          this.deps.onStateChanged({
            ...paused,
            attentionRequired:
              appErr.code === 'AUTH_REQUIRED'
                ? 'login'
                : appErr.code === 'VERIFICATION_REQUIRED'
                  ? 'verification'
                  : null
          })
          logEvent('warn', 'sync', `Sync stopped (${appErr.code}): ${appErr.message}`)
          return
        }
      }
    } catch (err) {
      if (signal.aborted) return
      const appErr = toAppError(err)
      const isAttention = ATTENTION_CODES.has(appErr.code)
      const paused = await this.deps.db.call('updateSyncState', accountId, {
        status: isAttention ? 'paused' : 'error',
        message: appErr.message,
        errorCode: appErr.code
      })
      this.deps.onStateChanged({
        ...paused,
        attentionRequired:
          appErr.code === 'AUTH_REQUIRED'
            ? 'login'
            : appErr.code === 'VERIFICATION_REQUIRED'
              ? 'verification'
              : null
      })
    }
  }
}
