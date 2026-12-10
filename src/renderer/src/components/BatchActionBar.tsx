import { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  Loader2,
  RotateCcw,
  Square,
  Trash2,
  X
} from 'lucide-react'
import type { BatchActionState, LibraryScope } from '../../../shared/contracts'

interface BatchActionBarProps {
  scope: LibraryScope
  selectionMode: boolean
  selectedCount: number
  loadedCount: number
  batchState: BatchActionState | null
  onSelectAllLoaded: () => void
  onClearSelection: () => void
  onExitSelectionMode: () => void
  onConfirmBatchRemove: () => void
  onCancelBatch: () => void
  onRetryFailed: (failedIds: string[]) => void
  onDismissBatchState: () => void
  onOpenDouyinWindow: () => void
}

export function BatchActionBar(props: BatchActionBarProps) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const actionLabel = props.scope === 'collections' ? '取消收藏' : '取消喜欢'
  const isRunning = props.batchState?.status === 'running'
  const showProgressBanner = Boolean(props.batchState && props.batchState.status !== 'idle')

  const progressPct =
    props.batchState && props.batchState.total > 0
      ? Math.min(100, Math.round((props.batchState.processed / props.batchState.total) * 100))
      : 0

  return (
    <>
      {/* Running / Finished Batch Progress Banner */}
      {showProgressBanner && props.batchState && (
        <div
          className={`shrink-0 px-4 py-2 border-b text-xs space-y-1.5 ${
            props.batchState.status === 'error' || props.batchState.status === 'paused'
              ? 'bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-200'
              : props.batchState.status === 'completed'
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-500/8 border-rose-500/15 text-zinc-700 dark:text-zinc-200'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {isRunning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500 shrink-0" />
              ) : props.batchState.status === 'completed' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              )}
              <span className="truncate font-medium">
                {props.batchState.message ||
                  `批量${props.batchState.scope === 'collections' ? '取消收藏' : '取消喜欢'}（${props.batchState.processed}/${props.batchState.total}）`}
              </span>
              <span className="text-[11px] opacity-75 tabular-nums shrink-0">
                成功 {props.batchState.succeeded}
                {props.batchState.failed > 0 ? ` · 失败 ${props.batchState.failed}` : ''}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {props.batchState.attentionRequired && (
                <button
                  type="button"
                  onClick={props.onOpenDouyinWindow}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 text-white font-medium hover:bg-amber-600 transition"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>
                    {props.batchState.attentionRequired === 'login' ? '打开抖音登录' : '打开窗口过验证'}
                  </span>
                </button>
              )}

              {!isRunning && props.batchState.failedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    props.onRetryFailed(props.batchState!.failedItems.map((f) => f.awemeId))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500 text-white font-medium hover:bg-rose-600 transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>重试未完成 ({props.batchState.failedItems.length})</span>
                </button>
              )}

              {isRunning ? (
                <button
                  type="button"
                  onClick={props.onCancelBatch}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-zinc-700 transition"
                >
                  <Square className="w-3 h-3" />
                  <span>停止批量</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={props.onDismissBatchState}
                  aria-label="关闭批量进度提示"
                  className="p-1 rounded-md opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {isRunning && (
            <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-rose-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Selection Toolbar */}
      {props.selectionMode && !isRunning && (
        <div className="shrink-0 px-4 py-2 border-b border-rose-200/80 dark:border-rose-900/50 bg-rose-50/75 dark:bg-rose-950/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
              <CheckSquare className="w-3.5 h-3.5" />
              <span>已选择 {props.selectedCount} 项</span>
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 hidden sm:inline">
              点击卡片勾选，按住 Shift 可连续区间选择
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={props.onSelectAllLoaded}
              disabled={props.loadedCount === 0}
              className="px-2.5 py-1 rounded-md bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-40 transition"
            >
              全选已加载 ({props.loadedCount})
            </button>
            {props.selectedCount > 0 && (
              <button
                type="button"
                onClick={props.onClearSelection}
                className="px-2.5 py-1 rounded-md bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition"
              >
                取消全选
              </button>
            )}
            <button
              type="button"
              disabled={props.selectedCount === 0}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-rose-600 text-white font-medium hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>
                批量{actionLabel} ({props.selectedCount})
              </span>
            </button>
            <button
              type="button"
              onClick={props.onExitSelectionMode}
              className="px-2 py-1 rounded-md text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 transition"
            >
              完成
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="batch-confirm-title"
            className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3
                  id="batch-confirm-title"
                  className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  确认批量{actionLabel} {props.selectedCount} 个作品？
                </h3>
                <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  此操作会向抖音账号发送{actionLabel}请求，并同步从本地归档移除成功项。为防止触发抖音风控，系统会自动以安全节奏逐条处理，途中可随时停止。
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false)
                  props.onConfirmBatchRemove()
                }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 shadow-xs transition"
              >
                确认批量{actionLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
