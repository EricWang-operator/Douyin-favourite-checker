import { Heart, History, LogIn, ShieldCheck } from 'lucide-react'
import type { Account } from '../../../shared/contracts'

interface EmptyStateProps {
  activeAccount: Account | null
  hasFilter: boolean
  onOpenLogin: () => void
  onStartHistorySync: () => void
  onClearFilter: () => void
}

export function EmptyState(props: EmptyStateProps) {
  if (props.hasFilter) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center mb-3 text-zinc-400">
          <Heart className="w-6 h-6" />
        </div>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">当前筛选条件下没有内容</h2>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">试试切换年份、清空搜索关键词或同步更多历史点赞</p>
        <button
          type="button"
          onClick={props.onClearFilter}
          className="mt-4 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 transition"
        >
          查看全部点赞
        </button>
      </div>
    )
  }

  const isLoggedIn = Boolean(props.activeAccount?.secUid)

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center shadow-lg mb-5">
        <Heart className="w-8 h-8 fill-current" />
      </div>

      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        {isLoggedIn ? '准备同步你的历史点赞' : '欢迎使用 Douyin Favourite Checker'}
      </h2>
      <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
        {isLoggedIn
          ? '你的抖音账号已连接。点击下方开始采集历史点赞后，所有记录将归档在本地，支持按年份秒级回看，无需再一直往下翻。'
          : '在内置浏览器窗口中扫码登录你的抖音账号，即可将全部历史点赞归档到 Mac 本地，按年份与月份快速重温多年前点赞的视频。'}
      </p>

      <div className="mt-6 flex items-center gap-3">
        {!isLoggedIn ? (
          <button
            type="button"
            onClick={props.onOpenLogin}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 shadow-sm transition"
          >
            <LogIn className="w-4 h-4" />
            <span>打开抖音窗口扫码登录</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={props.onStartHistorySync}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 shadow-sm transition"
          >
            <History className="w-4 h-4" />
            <span>开始采集历史点赞</span>
          </button>
        )}
      </div>

      <div className="mt-8 flex items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        <span>所有登录会话与数据仅保存在你的 Mac 本地，不上传任何外部服务器</span>
      </div>
    </div>
  )
}
