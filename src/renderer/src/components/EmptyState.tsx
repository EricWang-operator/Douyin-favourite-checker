import { ArrowLeftRight, Bookmark, Film, Heart, History, LogIn, ShieldCheck } from 'lucide-react'
import type { Account, LibraryScope } from '../../../shared/contracts'

interface EmptyStateProps {
  activeAccount: Account | null
  accountsCount: number
  scope: LibraryScope
  hasFilter: boolean
  onOpenLogin: () => void
  onOpenAccountSwitcher: () => void
  onStartHistorySync: () => void
  onClearFilter: () => void
}

export function EmptyState(props: EmptyStateProps) {
  const isCollections = props.scope === 'collections'
  const isPosts = props.scope === 'posts'
  const label = isCollections ? '收藏' : isPosts ? '发布' : '点赞'

  if (props.hasFilter) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center mb-3 text-zinc-400">
          {isCollections ? (
            <Bookmark className="w-6 h-6" />
          ) : isPosts ? (
            <Film className="w-6 h-6" />
          ) : (
            <Heart className="w-6 h-6" />
          )}
        </div>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          当前筛选条件下没有内容
        </h2>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          试试切换年份、清空搜索或筛选条件，或同步更多{label}记录
        </p>
        <button
          type="button"
          onClick={props.onClearFilter}
          className="mt-4 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 transition"
        >
          查看全部{label}
        </button>
      </div>
    )
  }

  const isLoggedIn = Boolean(props.activeAccount?.secUid && props.activeAccount?.lastVerifiedAt)
  const isLoggedOut = Boolean(props.activeAccount?.secUid && !props.activeAccount?.lastVerifiedAt)

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
      <div
        className={`w-16 h-16 rounded-2xl text-white flex items-center justify-center shadow-lg mb-5 ${
          isCollections
            ? 'bg-gradient-to-br from-amber-500 to-orange-600'
            : isPosts
              ? 'bg-gradient-to-br from-violet-500 to-indigo-600'
              : 'bg-gradient-to-br from-rose-500 to-pink-600'
        }`}
      >
        {isCollections ? (
          <Bookmark className="w-8 h-8 fill-current" />
        ) : isPosts ? (
          <Film className="w-8 h-8" />
        ) : (
          <Heart className="w-8 h-8 fill-current" />
        )}
      </div>

      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
        {isLoggedIn
          ? isCollections
            ? '准备同步你的抖音收藏夹'
            : isPosts
              ? '准备同步你发布的抖音作品'
              : '准备同步你的历史点赞'
          : isLoggedOut
            ? '登录会话已清理，请重新扫码登录'
            : '欢迎使用 Douyin Favourite Checker'}
      </h2>
      <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
        {isLoggedIn
          ? isCollections
            ? '点击下方采集收藏夹，将同步你账号下的全部收藏视频及自定义收藏夹分组，并支持按年份筛选、统计分析与批量管理。'
            : isPosts
              ? '点击下方同步全部发布作品，将获取你的全部公开/私密作品及点赞、评论、收藏、分享等核心指标，并自动生成多维度可视化图表。'
              : '你的抖音账号已连接。点击下方开始采集历史点赞后，所有记录将归档在本地，支持按年份秒级回看、统计洞察与批量管理。'
          : isLoggedOut
            ? '当前账号的登录会话已清理，重新扫码登录即可继续同步新记录；本地已归档数据不会丢失。'
            : '在内置浏览器窗口中扫码登录你的抖音账号，即可将全部历史点赞、收藏夹与个人发布作品归档到 Mac 本地，按年份与月份快速重温。'}
      </p>

      <div className="mt-6 flex items-center justify-center flex-wrap gap-3">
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
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold text-white shadow-sm transition ${
              isCollections
                ? 'bg-amber-500 hover:bg-amber-600'
                : isPosts
                  ? 'bg-violet-500 hover:bg-violet-600'
                  : 'bg-rose-500 hover:bg-rose-600'
            }`}
          >
            <History className="w-4 h-4" />
            <span>
              {isCollections
                ? '开始采集收藏夹内容'
                : isPosts
                  ? '开始同步我发布的视频'
                  : '开始采集历史点赞'}
            </span>
          </button>
        )}

        {props.accountsCount > 1 && (
          <button
            type="button"
            onClick={props.onOpenAccountSwitcher}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition"
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>切换其他账号</span>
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
