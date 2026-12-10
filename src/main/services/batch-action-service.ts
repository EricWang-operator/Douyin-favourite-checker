import type {
  BatchActionState,
  BatchFailedItem,
  BatchRemoveRequest,
  LibraryScope
} from '../../shared/contracts'
import { AppError, toAppError } from '../../shared/errors'
import type { DouyinEngine } from '../douyin/engine'
import { parseActionResponse } from '../douyin/parse'
import type { StorageClient } from '../storage/client'
import { logEvent } from '../diagnostics'

export interface BatchTiming {
  minIntervalMs: number
  maxIntervalMs: number
  cooldownEvery: number
  cooldownMs: number
  retryBaseMs: number
}

export const DEFAULT_BATCH_TIMING: BatchTiming = {
  minIntervalMs: 550,
  maxIntervalMs: 950,
  cooldownEvery: 25,
  cooldownMs: 3000,
  retryBaseMs: 2200
}

export interface BatchActionDependencies {
  db: Pick<StorageClient, 'call'>
  engine: Pick<DouyinEngine, 'request' | 'cancel'>
  onStateChanged: (state: BatchActionState) => void
  onCoversRemoved?: (filenames: string[]) => void
  onRunningChanged?: (running: boolean) => void
  isExternalBusy?: () => boolean
  timing?: BatchTiming
}

const RETRYABLE_CODES = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'BROWSER_NOT_READY',
  'EMPTY_RESPONSE',
  'RATE_LIMITED'
])
const ATTENTION_CODES = new Set(['AUTH_REQUIRED', 'VERIFICATION_REQUIRED'])

export class BatchActionService {
  private controller: AbortController | null = null
  private activePromise: Promise<void> | null = null
  private state: BatchActionState | null = null

  constructor(private readonly deps: BatchActionDependencies) {}

  isRunning(): boolean {
    return this.activePromise !== null
  }

  getState(): BatchActionState | null {
    return this.state
  }

  private resolveTiming(): BatchTiming {
    return this.deps.timing ?? DEFAULT_BATCH_TIMING
  }

  private randomIntervalMs(timing: BatchTiming, multiplier: number): number {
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

  private emit(next: BatchActionState): BatchActionState {
    this.state = next
    this.deps.onStateChanged(next)
    return next
  }

  async startRemove(req: BatchRemoveRequest): Promise<BatchActionState> {
    if (this.activePromise || this.deps.isExternalBusy?.()) {
      throw new AppError('BUSY', '当前已有同步或批量操作正在运行，请先停止后再试')
    }

    const awemeIds = [...new Set(req.awemeIds.filter((id) => /^\d{1,30}$/.test(id)))]
    if (awemeIds.length === 0) {
      throw new AppError('INVALID_RESPONSE', '请先选择至少一个有效作品')
    }

    const actionLabel = req.scope === 'collections' ? '取消收藏' : '取消喜欢'
    const initial: BatchActionState = {
      accountId: req.accountId,
      scope: req.scope,
      status: 'running',
      total: awemeIds.length,
      processed: 0,
      succeeded: 0,
      failed: 0,
      currentAwemeId: awemeIds[0] ?? null,
      succeededIds: [],
      failedItems: [],
      message: `正在批量${actionLabel}（0 / ${awemeIds.length}）…`,
      errorCode: null,
      attentionRequired: null
    }

    this.emit(initial)
    this.deps.onRunningChanged?.(true)
    const controller = new AbortController()
    this.controller = controller

    this.activePromise = this.runRemoveLoop(
      req.accountId,
      req.scope,
      awemeIds,
      controller.signal
    ).finally(() => {
      this.activePromise = null
      this.controller = null
      this.deps.onRunningChanged?.(false)
    })

    return initial
  }

  async cancel(): Promise<BatchActionState | null> {
    if (!this.state) return null
    if (this.activePromise) {
      this.controller?.abort()
      this.deps.engine.cancel()
      await this.activePromise
    }
    const actionLabel = this.state.scope === 'collections' ? '取消收藏' : '取消喜欢'
    return this.emit({
      ...this.state,
      status: 'cancelled',
      currentAwemeId: null,
      message: `已停止批量${actionLabel}（已完成 ${this.state.succeeded} / ${this.state.total}）`,
      attentionRequired: null
    })
  }

  private async executeSingleRemoval(
    accountId: string,
    scope: LibraryScope,
    awemeId: string
  ): Promise<void> {
    if (scope === 'likes') {
      const raw = await this.deps.engine.request(
        accountId,
        'unlike',
        { pc_client_type: '1' },
        {
          method: 'POST',
          body: {
            aweme_id: awemeId,
            item_type: '0',
            type: '0'
          },
          csrf: true
        }
      )
      parseActionResponse(raw, 'unlike')
      return
    }

    const raw = await this.deps.engine.request(
      accountId,
      'uncollect',
      {
        aweme_id: awemeId,
        action: '0',
        aweme_type: '0',
        pc_client_type: '1'
      },
      {
        method: 'POST',
        body: {
          aweme_id: awemeId,
          action: '0',
          aweme_type: '0'
        },
        csrf: true
      }
    )
    parseActionResponse(raw, 'uncollect')
  }

  private async runRemoveLoop(
    accountId: string,
    scope: LibraryScope,
    awemeIds: string[],
    signal: AbortSignal
  ): Promise<void> {
    const actionLabel = scope === 'collections' ? '取消收藏' : '取消喜欢'
    const timing = this.resolveTiming()
    const succeededIds: string[] = []
    const failedItems: BatchFailedItem[] = []
    let slowdownMultiplier = 1
    let processed = 0

    for (let i = 0; i < awemeIds.length; i++) {
      if (signal.aborted) return
      const awemeId = awemeIds[i]!

      if (i > 0 && timing.cooldownEvery > 0 && i % timing.cooldownEvery === 0) {
        this.emit({
          accountId,
          scope,
          status: 'running',
          total: awemeIds.length,
          processed,
          succeeded: succeededIds.length,
          failed: failedItems.length,
          currentAwemeId: awemeId,
          succeededIds: [...succeededIds],
          failedItems: [...failedItems],
          message: `已完成 ${processed} / ${awemeIds.length}，短暂停顿防风控中…`,
          errorCode: null,
          attentionRequired: null
        })
        await this.wait(timing.cooldownMs, signal)
        if (signal.aborted) return
      }

      let retries = 0
      while (!signal.aborted) {
        try {
          await this.executeSingleRemoval(accountId, scope, awemeId)
          if (signal.aborted) return

          const orphanedCovers = await this.deps.db.call('removeItemsLocally', accountId, scope, [
            awemeId
          ])
          if (orphanedCovers.length > 0) {
            this.deps.onCoversRemoved?.(orphanedCovers)
          }

          succeededIds.push(awemeId)
          processed++
          this.emit({
            accountId,
            scope,
            status: 'running',
            total: awemeIds.length,
            processed,
            succeeded: succeededIds.length,
            failed: failedItems.length,
            currentAwemeId: awemeIds[i + 1] ?? null,
            succeededIds: [...succeededIds],
            failedItems: [...failedItems],
            message: `正在批量${actionLabel}（${processed} / ${awemeIds.length}，成功 ${succeededIds.length}）…`,
            errorCode: null,
            attentionRequired: null
          })
          break
        } catch (err) {
          if (signal.aborted) return
          const appErr = toAppError(err)

          if (appErr.code === 'CONTENT_UNAVAILABLE') {
            failedItems.push({
              awemeId,
              code: appErr.code,
              message: appErr.message
            })
            processed++
            this.emit({
              accountId,
              scope,
              status: 'running',
              total: awemeIds.length,
              processed,
              succeeded: succeededIds.length,
              failed: failedItems.length,
              currentAwemeId: awemeIds[i + 1] ?? null,
              succeededIds: [...succeededIds],
              failedItems: [...failedItems],
              message: `正在批量${actionLabel}（${processed} / ${awemeIds.length}，跳过失效作品）…`,
              errorCode: null,
              attentionRequired: null
            })
            break
          }

          if (RETRYABLE_CODES.has(appErr.code) && retries < 2) {
            retries++
            slowdownMultiplier = Math.min(4, slowdownMultiplier * 2)
            const backoff = timing.retryBaseMs * Math.pow(2, retries - 1)
            logEvent('warn', 'batch', `Retry ${actionLabel} ${awemeId} (${appErr.code}) in ${backoff}ms`)
            this.emit({
              accountId,
              scope,
              status: 'running',
              total: awemeIds.length,
              processed,
              succeeded: succeededIds.length,
              failed: failedItems.length,
              currentAwemeId: awemeId,
              succeededIds: [...succeededIds],
              failedItems: [...failedItems],
              message: `${appErr.message}，自动降速重试中 (${retries}/2)…`,
              errorCode: appErr.code,
              attentionRequired: null
            })
            await this.wait(backoff, signal)
            continue
          }

          // Auth / Verification / Risk control stops remaining items safely
          const isAttention = ATTENTION_CODES.has(appErr.code)
          for (let j = i; j < awemeIds.length; j++) {
            failedItems.push({
              awemeId: awemeIds[j]!,
              code: appErr.code,
              message: appErr.message
            })
          }
          this.emit({
            accountId,
            scope,
            status: isAttention ? 'paused' : 'error',
            total: awemeIds.length,
            processed,
            succeeded: succeededIds.length,
            failed: failedItems.length,
            currentAwemeId: null,
            succeededIds: [...succeededIds],
            failedItems: [...failedItems],
            message: `批量${actionLabel}已中止：已成功 ${succeededIds.length} 条，剩余 ${awemeIds.length - i} 条未处理（${appErr.message}）`,
            errorCode: appErr.code,
            attentionRequired:
              appErr.code === 'AUTH_REQUIRED'
                ? 'login'
                : appErr.code === 'VERIFICATION_REQUIRED'
                  ? 'verification'
                  : null
          })
          logEvent(
            'warn',
            'batch',
            `Batch ${scope} stopped (${appErr.code}): succeeded=${succeededIds.length}, remaining=${awemeIds.length - i}`
          )
          return
        }
      }

      if (i < awemeIds.length - 1) {
        await this.wait(this.randomIntervalMs(timing, slowdownMultiplier), signal)
      }
    }

    if (signal.aborted) return

    const summary =
      failedItems.length > 0
        ? `批量${actionLabel}完成：成功 ${succeededIds.length} 条，失败/跳过 ${failedItems.length} 条`
        : `批量${actionLabel}完成：已成功处理 ${succeededIds.length} 条`

    this.emit({
      accountId,
      scope,
      status: 'completed',
      total: awemeIds.length,
      processed,
      succeeded: succeededIds.length,
      failed: failedItems.length,
      currentAwemeId: null,
      succeededIds: [...succeededIds],
      failedItems: [...failedItems],
      message: summary,
      errorCode: null,
      attentionRequired: null
    })
    logEvent(
      'info',
      'batch',
      `Batch ${scope} completed: succeeded=${succeededIds.length}, failed=${failedItems.length}`
    )
  }
}
