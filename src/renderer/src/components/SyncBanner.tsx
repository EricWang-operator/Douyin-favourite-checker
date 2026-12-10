import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Square } from 'lucide-react'
import type { AttentionKind, SyncState } from '../../../shared/contracts'

interface SyncBannerProps {
  syncState: SyncState | null
  attention: AttentionKind | null
  onOpenDouyinWindow: () => void
  onResumeHistory: () => void
  onStopSync: () => void
}

export function SyncBanner(props: SyncBannerProps) {
  const state = props.syncState
  const needAttention = props.attention ?? state?.attentionRequired ?? null
  if (!state && !needAttention) return null

  const isRunning = state?.status === 'running'
  const isError = state?.status === 'error' || Boolean(needAttention)
  const isCompleted = state?.status === 'completed'
  const showBanner =
    isRunning || isError || needAttention !== null || (state?.status === 'paused' && Boolean(state.message))

  if (!showBanner) return null

  return (
    <div
      className={`shrink-0 px-4 py-2 border-b text-xs flex items-center justify-between gap-3 ${
        isError
          ? 'bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-200'
          : isCompleted
            ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-800 dark:text-emerald-200'
            : 'bg-rose-500/8 border-rose-500/15 text-zinc-700 dark:text-zinc-200'
      }`}
    >
      <div className="flex items-center gap-2 min-w-0">
        {isRunning ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500 shrink-0" />
        ) : isError ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        ) : (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        )}
        <span className="truncate">
          {state?.message ||
            (needAttention === 'login'
              ? '请在抖音窗口完成扫码登录'
              : needAttention === 'verification'
                ? '请在抖音窗口完成安全验证'
                : '正在同步…')}
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {needAttention && (
          <button
            type="button"
            onClick={props.onOpenDouyinWindow}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 text-white font-medium hover:bg-amber-600 transition"
          >
            <ExternalLink className="w-3 h-3" />
            <span>{needAttention === 'login' ? '打开抖音扫码登录' : '打开窗口过验证'}</span>
          </button>
        )}

        {!isRunning && state?.status === 'paused' && !state.historyDone && (
          <button
            type="button"
            onClick={props.onResumeHistory}
            className="px-2.5 py-1 rounded-md bg-rose-500 text-white font-medium hover:bg-rose-600 transition"
          >
            继续同步
          </button>
        )}

        {isRunning && (
          <button
            type="button"
            onClick={props.onStopSync}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-300 dark:hover:bg-zinc-700 transition"
          >
            <Square className="w-3 h-3" />
            <span>停止</span>
          </button>
        )}
      </div>
    </div>
  )
}
