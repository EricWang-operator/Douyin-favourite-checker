import type { Account, LibraryScope, SyncMode, SyncSpeed, SyncState } from '../../shared/contracts'
import { AppError, toAppError } from '../../shared/errors'
import { estimatePageLikedTimestamps } from '../douyin/cursor-time'
import type { DouyinEngine } from '../douyin/engine'
import {
  parseCollectFoldersPage,
  parseCollectionPage,
  parseIdentity,
  parseLikedPage,
  parsePostsPage,
  type ParsedCollectionFolder
} from '../douyin/parse'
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
  isExternalBusy?: () => boolean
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
  private currentScope: LibraryScope = 'likes'

  constructor(private readonly deps: SyncDependencies) {}

  isRunning(): boolean {
    return this.activePromise !== null
  }

  getActiveAccountId(): string | null {
    return this.currentAccountId
  }

  getActiveScope(): LibraryScope | null {
    return this.activePromise ? this.currentScope : null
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

  async start(
    accountId: string,
    mode: SyncMode,
    scope: LibraryScope = 'likes'
  ): Promise<SyncState> {
    if (this.activePromise || this.deps.isExternalBusy?.()) {
      throw new AppError('BUSY', '已有同步或批量任务正在运行，请先暂停或停止当前任务')
    }

    const label =
      scope === 'collections' ? '收藏' : scope === 'posts' ? '发布作品' : '点赞'
    const existing = await this.deps.db.call('getSyncState', accountId, scope)
    const startCursor = mode === 'history' ? existing.tailCursor || '0' : '0'
    if (mode === 'history' && existing.historyDone) {
      const doneState = await this.deps.db.call(
        'updateSyncState',
        accountId,
        {
          mode: 'history',
          status: 'completed',
          message: `全部历史${label}已同步完成`,
          errorCode: null
        },
        scope
      )
      this.deps.onStateChanged(doneState)
      return doneState
    }

    const runningState = await this.deps.db.call(
      'updateSyncState',
      accountId,
      {
        mode,
        status: 'running',
        sessionPages: 0,
        sessionNewItems: 0,
        message:
          mode === 'head'
            ? `正在检查最新${label}...`
            : `正在从断点继续同步历史${label}...`,
        errorCode: null
      },
      scope
    )

    this.deps.onStateChanged(runningState)
    this.deps.onRunningChanged?.(true)
    this.currentAccountId = accountId
    this.currentScope = scope
    const controller = new AbortController()
    this.controller = controller

    const runner =
      scope === 'collections'
        ? this.runCollectionsLoop(accountId, mode, startCursor, controller.signal)
        : scope === 'posts'
          ? this.runPostsLoop(accountId, mode, startCursor, controller.signal)
          : this.runLikesLoop(accountId, mode, startCursor, controller.signal)

    this.activePromise = runner.finally(() => {
      this.activePromise = null
      this.controller = null
      this.currentAccountId = null
      this.deps.onRunningChanged?.(false)
      this.deps.onCoversQueued?.()
    })

    return runningState
  }

  async pause(accountId?: string, scope?: LibraryScope): Promise<SyncState | null> {
    const targetId = accountId ?? this.currentAccountId
    if (!targetId) return null
    const targetScope = scope ?? this.currentScope

    if (this.activePromise && this.currentAccountId === targetId) {
      this.controller?.abort()
      this.deps.engine.cancel()
      await this.activePromise
    }

    const state = await this.deps.db.call(
      'updateSyncState',
      targetId,
      {
        status: 'paused',
        message: '已暂停同步，断点进度已保存'
      },
      targetScope
    )
    this.deps.onStateChanged(state)
    return state
  }

  async stop(accountId?: string, scope?: LibraryScope): Promise<SyncState | null> {
    const targetId = accountId ?? this.currentAccountId
    if (!targetId) return null
    const targetScope = scope ?? this.currentScope

    if (this.activePromise && this.currentAccountId === targetId) {
      this.controller?.abort()
      this.deps.engine.cancel()
      await this.activePromise
    }

    const state = await this.deps.db.call(
      'updateSyncState',
      targetId,
      {
        status: 'idle',
        message: '已停止同步'
      },
      targetScope
    )
    this.deps.onStateChanged(state)
    return state
  }

  private async ensureAccountIdentity(accountId: string, refreshProfile = false): Promise<Account> {
    const existing = await this.deps.db.call('getAccount', accountId)
    if (!refreshProfile && existing?.secUid && existing.lastVerifiedAt) return existing

    let raw: Record<string, any>
    try {
      raw = await this.deps.engine.request(accountId, 'self')
    } catch (err) {
      const appErr = toAppError(err)
      if (refreshProfile && existing?.secUid && existing.lastVerifiedAt && !ATTENTION_CODES.has(appErr.code)) {
        return existing
      }
      throw err
    }

    const identity = parseIdentity(raw)
    if (
      existing?.secUid &&
      existing.secUid !== identity.secUid &&
      (existing.likesCount > 0 || existing.collectionsCount > 0 || existing.postsCount > 0)
    ) {
      throw new AppError(
        'AUTH_REQUIRED',
        `当前登录的抖音账号「${identity.nickname || '抖音用户'}」与本地账号「${existing.nickname}」不一致，请通过「切换账号」切换后再同步。`
      )
    }
    const { account } = await this.deps.db.call('bindAccountIdentity', accountId, identity)
    return account
  }

  private async emitStoppedError(
    accountId: string,
    scope: LibraryScope,
    err: unknown
  ): Promise<void> {
    const appErr = toAppError(err)
    const isAttention = ATTENTION_CODES.has(appErr.code)
    const paused = await this.deps.db.call(
      'updateSyncState',
      accountId,
      {
        status: isAttention ? 'paused' : 'error',
        message: appErr.message,
        errorCode: appErr.code
      },
      scope
    )
    this.deps.onStateChanged({
      ...paused,
      attentionRequired:
        appErr.code === 'AUTH_REQUIRED'
          ? 'login'
          : appErr.code === 'VERIFICATION_REQUIRED'
            ? 'verification'
            : null
    })
    logEvent('warn', 'sync', `Sync stopped (${scope}/${appErr.code}): ${appErr.message}`)
  }

  private async runLikesLoop(
    accountId: string,
    mode: SyncMode,
    initialCursor: string,
    signal: AbortSignal
  ): Promise<void> {
    const scope: LibraryScope = 'likes'
    const generation = await this.deps.db.call('getNextGeneration', accountId, mode, scope)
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

          if (!page.hasMore) {
            const confirmKey = `${cursor}:${page.items.length}`
            if (lastEndConfirmKey !== confirmKey && mode === 'history') {
              lastEndConfirmKey = confirmKey
              const confirmingState = await this.deps.db.call(
                'updateSyncState',
                accountId,
                {
                  message: '收到列表末尾标记，正在二次确认...'
                },
                scope
              )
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
            scope,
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

          if (mode === 'head' && saved.newItemsCount === 0 && saved.knownItemsCount > 0) {
            const completed = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                status: 'completed',
                message: `已是最新点赞（本次新增 ${sessionNewItems} 条）`,
                errorCode: null
              },
              scope
            )
            this.deps.onStateChanged(completed)
            logEvent('info', 'sync', `Head sync caught up: newItems=${sessionNewItems}`)
            return
          }

          if (!page.hasMore) {
            const completed = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                status: 'completed',
                historyDone: mode === 'history' ? true : undefined,
                message:
                  mode === 'history'
                    ? `历史点赞全部同步完成（共 ${saved.totalItemsCount} 条）`
                    : `最新点赞同步完成（本次新增 ${sessionNewItems} 条）`,
                errorCode: null
              },
              scope
            )
            this.deps.onStateChanged(completed)
            logEvent('info', 'sync', `Sync completed (likes/${mode}): total=${saved.totalItemsCount}`)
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
            logEvent(
              'warn',
              'sync',
              `Retryable error ${appErr.code}, retry #${retries} in ${backoff}ms (slowdown=${slowdownMultiplier}x)`
            )
            const retryState = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                message: `${appErr.message}，已自动降速并将在 ${Math.round(backoff / 1000)} 秒后重试 (${retries}/2)...`,
                errorCode: appErr.code
              },
              scope
            )
            this.deps.onStateChanged(retryState)
            await this.wait(backoff, signal)
            continue
          }

          await this.emitStoppedError(accountId, scope, appErr)
          return
        }
      }
    } catch (err) {
      if (signal.aborted) return
      await this.emitStoppedError(accountId, scope, err)
    }
  }

  private async fetchAllCollectionFolders(
    accountId: string,
    signal: AbortSignal
  ): Promise<ParsedCollectionFolder[]> {
    const folders: ParsedCollectionFolder[] = []
    const seen = new Set<string>()
    let cursor = '0'
    let guardPages = 0

    while (!signal.aborted && guardPages < 30) {
      guardPages++
      const timing = this.resolveTiming()
      const raw = await this.deps.engine.request(
        accountId,
        'collectFolders',
        {
          cursor,
          count: '20',
          publish_video_strategy_type: '2',
          pc_client_type: '1'
        },
        { skipPageStateCheck: true }
      )
      if (signal.aborted) break

      const page = parseCollectFoldersPage(raw)
      for (const folder of page.folders) {
        if (!seen.has(folder.folderId)) {
          seen.add(folder.folderId)
          folders.push(folder)
        }
      }

      if (!page.hasMore || page.cursor === cursor) break
      cursor = page.cursor
      await this.wait(this.randomIntervalMs(timing, 1), signal)
    }

    return folders
  }

  private async syncFolderVideos(
    accountId: string,
    folders: ParsedCollectionFolder[],
    signal: AbortSignal
  ): Promise<number> {
    let syncedFolderCount = 0
    for (let idx = 0; idx < folders.length; idx++) {
      if (signal.aborted) break
      const folder = folders[idx]!
      const state = await this.deps.db.call(
        'updateSyncState',
        accountId,
        {
          status: 'running',
          message: `正在同步收藏夹「${folder.name}」（${idx + 1}/${folders.length}）...`,
          errorCode: null
        },
        'collections'
      )
      this.deps.onStateChanged(state)

      let cursor = '0'
      let position = 0
      let pageIndex = 0
      let retries = 0

      while (!signal.aborted && pageIndex < 200) {
        const timing = this.resolveTiming()
        try {
          const raw = await this.deps.engine.request(
            accountId,
            'collectFolderVideos',
            {
              collects_id: folder.folderId,
              cursor,
              count: '20',
              publish_video_strategy_type: '2',
              pc_client_type: '1'
            },
            { allowEmpty: true, skipPageStateCheck: true }
          )
          if (signal.aborted) break

          const page = parseCollectionPage(raw, {
            allowEmpty: true,
            operation: 'collectFolderVideos'
          })
          retries = 0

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

          await this.deps.db.call('saveCollectionFolderItems', {
            accountId,
            folderId: folder.folderId,
            items: saveItems,
            startPosition: position,
            clearExisting: pageIndex === 0
          })

          position += saveItems.length
          pageIndex++

          if (!page.hasMore || page.items.length === 0 || page.cursor === cursor) {
            break
          }
          cursor = page.cursor
          await this.wait(this.randomIntervalMs(timing, 1), signal)
        } catch (err) {
          if (signal.aborted) return syncedFolderCount
          const appErr = toAppError(err)
          if (ATTENTION_CODES.has(appErr.code)) {
            throw appErr
          }
          if (RETRYABLE_CODES.has(appErr.code) && retries < 2) {
            retries++
            await this.wait(timing.retryBaseMs * retries, signal)
            continue
          }
          logEvent(
            'warn',
            'sync',
            `Folder sync skipped (${folder.folderId}/${appErr.code}): ${appErr.message}`
          )
          break
        }
      }
      syncedFolderCount++
    }
    return syncedFolderCount
  }

  private async runCollectionsLoop(
    accountId: string,
    mode: SyncMode,
    initialCursor: string,
    signal: AbortSignal
  ): Promise<void> {
    const scope: LibraryScope = 'collections'
    const generation = await this.deps.db.call('getNextGeneration', accountId, mode, scope)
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
    let syncedFolders: ParsedCollectionFolder[] = []
    const startedAt = Date.now()

    try {
      await this.ensureAccountIdentity(accountId)

      // Phase 1: Sync collection folders metadata when starting from head or cursor 0
      if (mode === 'head' || cursor === '0') {
        const folderState = await this.deps.db.call(
          'updateSyncState',
          accountId,
          {
            status: 'running',
            message: '正在读取收藏夹列表...'
          },
          scope
        )
        this.deps.onStateChanged(folderState)

        try {
          syncedFolders = await this.fetchAllCollectionFolders(accountId, signal)
          if (signal.aborted) return
          await this.deps.db.call('saveCollectionFolders', accountId, syncedFolders)
        } catch (err) {
          if (signal.aborted) return
          const appErr = toAppError(err)
          if (ATTENTION_CODES.has(appErr.code)) {
            await this.emitStoppedError(accountId, scope, appErr)
            return
          }
          logEvent('warn', 'sync', `Collection folder list unavailable (${appErr.code}), continuing with all collections`)
          const existingFolders = await this.deps.db.call('listCollectionFolders', accountId)
          syncedFolders = existingFolders.map((f) => ({
            folderId: f.folderId,
            name: f.name,
            coverUrl: f.coverUrl,
            remoteCount: f.remoteCount
          }))
        }
      } else {
        const existingFolders = await this.deps.db.call('listCollectionFolders', accountId)
        syncedFolders = existingFolders.map((f) => ({
          folderId: f.folderId,
          name: f.name,
          coverUrl: f.coverUrl,
          remoteCount: f.remoteCount
        }))
      }

      // Phase 2: Sync all collected videos via listcollection
      let caughtUp = false
      while (!signal.aborted) {
        const timing = this.resolveTiming()
        const pageSize = Math.min(timing.pageSize, 20)

        if (segmentPages >= timing.pagesPerSegment) {
          await this.wait(timing.cooldownMs, signal)
          if (signal.aborted) break
          segmentPages = 0
        }

        try {
          const raw = await this.deps.engine.request(
            accountId,
            'collections',
            {
              publish_video_strategy_type: '2',
              pc_client_type: '1'
            },
            {
              method: 'POST',
              body: {
                count: String(pageSize),
                cursor
              },
              allowEmpty: true,
              skipPageStateCheck: true
            }
          )
          if (signal.aborted) break

          const page = parseCollectionPage(raw, { allowEmpty: true, operation: 'collections' })
          retries = 0
          cleanStreak++
          if (cleanStreak >= 25 && slowdownMultiplier > 1) {
            slowdownMultiplier = Math.max(1, slowdownMultiplier / 2)
            cleanStreak = 0
          }

          if (page.items.length === 0 && page.hasMore) {
            consecutiveEmptyProbes++
            if (consecutiveEmptyProbes > 3) {
              throw new AppError(
                'EMPTY_PAGE',
                '收藏列表连续多页未返回数据（可能触及平台限制），已保留当前断点。'
              )
            }
            if (page.cursor === cursor) {
              throw new AppError('EMPTY_PAGE', '收藏列表空页游标未推进，已保留当前断点。')
            }
            cursor = page.cursor
            await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
            continue
          }
          consecutiveEmptyProbes = 0

          if (!page.hasMore) {
            const confirmKey = `${cursor}:${page.items.length}`
            if (lastEndConfirmKey !== confirmKey && mode === 'history' && page.items.length > 0) {
              lastEndConfirmKey = confirmKey
              const confirmingState = await this.deps.db.call(
                'updateSyncState',
                accountId,
                {
                  message: '收到收藏列表末尾标记，正在二次确认...'
                },
                scope
              )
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
          const progressMessage = `已同步收藏 ${sessionPages} 页（本次 +${sessionNewItems + saveItems.length} 条${speedTag}）`

          const saved = await this.deps.db.call('saveLikedPage', {
            accountId,
            scope,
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

          if (mode === 'head' && saved.newItemsCount === 0 && saved.knownItemsCount > 0) {
            caughtUp = true
            break
          }

          if (!page.hasMore) {
            break
          }

          if (page.cursor === cursor) {
            throw new AppError('INVALID_RESPONSE', '收藏分页游标未前进，已停止并保留断点')
          }

          cursor = page.cursor
          this.deps.onStateChanged({
            ...saved.syncState,
            status: 'running',
            message: `已同步收藏 ${sessionPages} 页（累计 ${saved.totalItemsCount} 条${speedTag}）`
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
            const retryState = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                message: `${appErr.message}，已自动降速并将在 ${Math.round(backoff / 1000)} 秒后重试 (${retries}/2)...`,
                errorCode: appErr.code
              },
              scope
            )
            this.deps.onStateChanged(retryState)
            await this.wait(backoff, signal)
            continue
          }

          await this.emitStoppedError(accountId, scope, appErr)
          return
        }
      }

      if (signal.aborted) return

      // Phase 3: Sync videos inside each custom collection folder so folder filtering is accurate
      let foldersSynced = 0
      if (syncedFolders.length > 0) {
        foldersSynced = await this.syncFolderVideos(accountId, syncedFolders, signal)
        if (signal.aborted) return
      }

      const finalCountState = await this.deps.db.call('getSyncState', accountId, scope)
      const folderSuffix = foldersSynced > 0 ? `，含 ${foldersSynced} 个自定义收藏夹` : ''
      const completed = await this.deps.db.call(
        'updateSyncState',
        accountId,
        {
          status: 'completed',
          historyDone: mode === 'history' ? true : undefined,
          message: caughtUp
            ? `已是最新收藏（本次新增 ${sessionNewItems} 条${folderSuffix}）`
            : mode === 'history'
              ? `全部收藏已同步完成（共 ${finalCountState.totalItems} 条${folderSuffix}）`
              : `最新收藏同步完成（本次新增 ${sessionNewItems} 条${folderSuffix}）`,
          errorCode: null
        },
        scope
      )
      this.deps.onStateChanged(completed)
      logEvent(
        'info',
        'sync',
        `Sync completed (collections/${mode}): total=${finalCountState.totalItems}, folders=${foldersSynced}`
      )
    } catch (err) {
      if (signal.aborted) return
      await this.emitStoppedError(accountId, scope, err)
    }
  }

  private async runPostsLoop(
    accountId: string,
    mode: SyncMode,
    initialCursor: string,
    signal: AbortSignal
  ): Promise<void> {
    const scope: LibraryScope = 'posts'
    const generation = await this.deps.db.call('getNextGeneration', accountId, mode, scope)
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
      const account = await this.ensureAccountIdentity(accountId, true)
      const secUid = account.secUid!

      while (!signal.aborted) {
        const timing = this.resolveTiming()
        const pageSize = Math.min(timing.pageSize, 18)

        if (segmentPages >= timing.pagesPerSegment) {
          logEvent('info', 'sync', `Cooldown pause after ${segmentPages} posts pages`)
          await this.wait(timing.cooldownMs, signal)
          if (signal.aborted) break
          segmentPages = 0
        }

        try {
          const raw = await this.deps.engine.request(
            accountId,
            'posts',
            {
              sec_user_id: secUid,
              max_cursor: cursor,
              count: String(pageSize),
              locate_query: 'false',
              show_live_replay_strategy: '1',
              publish_video_strategy_type: '2',
              pc_client_type: '1'
            },
            { allowEmpty: true, skipPageStateCheck: true }
          )
          if (signal.aborted) break

          const page = parsePostsPage(raw, { allowEmpty: true })
          retries = 0
          cleanStreak++
          if (cleanStreak >= 25 && slowdownMultiplier > 1) {
            slowdownMultiplier = Math.max(1, slowdownMultiplier / 2)
            cleanStreak = 0
          }

          if (page.items.length === 0 && page.hasMore) {
            consecutiveEmptyProbes++
            if (consecutiveEmptyProbes > 3) {
              throw new AppError(
                'EMPTY_PAGE',
                '发布列表连续多页未返回作品数据（可能触及平台限制），已保留当前断点。'
              )
            }
            if (page.cursor === cursor) {
              throw new AppError('EMPTY_PAGE', '发布列表空页游标未推进，已保留当前断点。')
            }
            cursor = page.cursor
            await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
            continue
          }
          consecutiveEmptyProbes = 0

          if (!page.hasMore) {
            const confirmKey = `${cursor}:${page.items.length}`
            if (lastEndConfirmKey !== confirmKey && mode === 'history' && page.items.length > 0) {
              lastEndConfirmKey = confirmKey
              const confirmingState = await this.deps.db.call(
                'updateSyncState',
                accountId,
                {
                  message: '收到发布列表末尾标记，正在二次确认...'
                },
                scope
              )
              this.deps.onStateChanged(confirmingState)
              await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
              continue
            }
          } else {
            lastEndConfirmKey = null
          }

          const saveItems = page.items.map((work) => ({
            work,
            approxLikedAt: work.publishedAt,
            likedAtSource: 'published_fallback' as const
          }))

          const latestPubTs = saveItems.find((item) => item.work.publishedAt > 0)?.work.publishedAt ?? 0
          const approxYear = latestPubTs > 0 ? new Date(latestPubTs * 1000).getFullYear() : null

          sessionPages++
          segmentPages++
          sessionFetchedItems += saveItems.length

          const elapsedSec = Math.max(1, (Date.now() - startedAt) / 1000)
          const itemsPerSec = Math.round(sessionFetchedItems / elapsedSec)
          const speedTag = itemsPerSec > 0 ? ` · ${itemsPerSec} 条/秒` : ''
          const yearLabel = approxYear ? `当前 ${approxYear} 年 · ` : ''
          const progressMessage = `已同步发布作品 ${sessionPages} 页（${yearLabel}本次扫描 ${sessionFetchedItems} 条${speedTag}）`

          const saved = await this.deps.db.call('saveLikedPage', {
            accountId,
            scope,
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

          if (mode === 'head' && saved.newItemsCount === 0 && saved.knownItemsCount > 0) {
            const completed = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                status: 'completed',
                message:
                  sessionNewItems > 0
                    ? `最新发布已同步（本次新增 ${sessionNewItems} 条，已刷新互动数据）`
                    : '已是最新发布作品（已刷新首页作品互动数据）',
                errorCode: null
              },
              scope
            )
            this.deps.onStateChanged(completed)
            logEvent('info', 'sync', `Posts head sync caught up: newItems=${sessionNewItems}`)
            return
          }

          if (!page.hasMore) {
            const completed = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                status: 'completed',
                historyDone: mode === 'history' ? true : undefined,
                message:
                  mode === 'history'
                    ? `全部发布作品已同步完成（共 ${saved.totalItemsCount} 条）`
                    : `最新发布作品同步完成（本次新增 ${sessionNewItems} 条）`,
                errorCode: null
              },
              scope
            )
            this.deps.onStateChanged(completed)
            logEvent('info', 'sync', `Sync completed (posts/${mode}): total=${saved.totalItemsCount}`)
            return
          }

          if (page.cursor === cursor) {
            throw new AppError('INVALID_RESPONSE', '发布列表分页游标未前进，已停止并保留断点')
          }

          cursor = page.cursor
          this.deps.onStateChanged({
            ...saved.syncState,
            status: 'running',
            message: `已同步发布作品 ${sessionPages} 页（${yearLabel}累计 ${saved.totalItemsCount} 条${speedTag}）`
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
            logEvent(
              'warn',
              'sync',
              `Retryable posts error ${appErr.code}, retry #${retries} in ${backoff}ms`
            )
            const retryState = await this.deps.db.call(
              'updateSyncState',
              accountId,
              {
                message: `${appErr.message}，已自动降速并将在 ${Math.round(backoff / 1000)} 秒后重试 (${retries}/2)...`,
                errorCode: appErr.code
              },
              scope
            )
            this.deps.onStateChanged(retryState)
            await this.wait(backoff, signal)
            continue
          }

          await this.emitStoppedError(accountId, scope, appErr)
          return
        }
      }
    } catch (err) {
      if (signal.aborted) return
      await this.emitStoppedError(accountId, scope, err)
    }
  }
}
