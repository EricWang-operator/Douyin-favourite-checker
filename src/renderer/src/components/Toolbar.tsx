import type { RefObject } from 'react'
import {
  BarChart3,
  CheckSquare,
  History,
  Pause,
  RefreshCw,
  Search,
  Shuffle,
  Tag,
  User,
  X
} from 'lucide-react'
import type {
  LibraryScope,
  MediaType,
  SortOrder,
  SyncSpeed,
  SyncState,
  TimeDimension
} from '../../../shared/contracts'

interface ToolbarProps {
  scope: LibraryScope
  heading: string
  totalMatching: number
  search: string
  searchInputRef: RefObject<HTMLInputElement | null>
  authorFilter: string | null
  categoryFilter: string | null
  mediaType: 'all' | MediaType
  sort: SortOrder
  dimension: TimeDimension
  syncSpeed: SyncSpeed
  syncState: SyncState | null
  anySyncRunning: boolean
  batchRunning: boolean
  selectionMode: boolean
  hasAccount: boolean
  onSearchChange: (val: string) => void
  onClearAuthorFilter: () => void
  onClearCategoryFilter: () => void
  onMediaTypeChange: (val: 'all' | MediaType) => void
  onSortChange: (val: SortOrder) => void
  onSyncSpeedChange: (speed: SyncSpeed) => void
  onToggleSelectionMode: () => void
  onRandomPick: () => void
  onStartHeadSync: () => void
  onStartHistorySync: () => void
  onPauseSync: () => void
  onOpenPublishedStats?: () => void
  onRefreshAllPosts?: () => void
}

export function Toolbar(props: ToolbarProps) {
  const isRunning = props.syncState?.status === 'running'
  const historyDone = props.syncState?.historyDone ?? false
  const isCollections = props.scope === 'collections'
  const isPosts = props.scope === 'posts'
  const scopeLabel = isCollections ? '收藏' : isPosts ? '发布' : '点赞'
  const syncDisabled = !props.hasAccount || props.batchRunning || (props.anySyncRunning && !isRunning)

  return (
    <header className="shrink-0 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md">
      <div className="h-11 px-4 flex items-center justify-between gap-3 app-drag">
        <div className="flex items-baseline gap-2 min-w-0 app-no-drag">
          <h1 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
            {props.heading}
          </h1>
          <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
            {props.totalMatching} 条
          </span>
        </div>

        <div className="flex items-center gap-2 app-no-drag">
          <select
            value={props.syncSpeed}
            onChange={(e) => props.onSyncSpeedChange(e.target.value as SyncSpeed)}
            title="同步速度档位（切换后立即生效，如遇限流会自动降速）"
            className="px-2 py-1.5 rounded-lg text-xs bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700/70 text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
          >
            <option value="fast">极速同步</option>
            <option value="balanced">标准速度</option>
            <option value="safe">保守防风控</option>
          </select>

          {isPosts ? (
            props.onOpenPublishedStats && (
              <button
                type="button"
                disabled={!props.hasAccount}
                onClick={props.onOpenPublishedStats}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-violet-500/12 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="查看我发布视频的完整图表看板"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>作品数据看板</span>
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={!props.hasAccount || props.totalMatching === 0 || props.anySyncRunning || props.batchRunning}
              onClick={props.onToggleSelectionMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed transition ${
                props.selectionMode
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 ring-1 ring-rose-500/40'
                  : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700'
              }`}
              title={`多选作品进行批量取消${isCollections ? '收藏' : '喜欢'}`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>{props.selectionMode ? '退出多选' : '批量管理'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!props.hasAccount || props.totalMatching === 0}
            onClick={props.onRandomPick}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
            title="在当前筛选范围内随机播放一条"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>随机漫游</span>
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={props.onPauseSync}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 transition"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>暂停同步</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={syncDisabled}
                onClick={props.onStartHeadSync}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title={`增量检查顶部最新${scopeLabel}`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>更新最新</span>
              </button>
              <button
                type="button"
                disabled={syncDisabled || (!isPosts && historyDone)}
                onClick={() => {
                  if (isPosts && historyDone && props.onRefreshAllPosts) {
                    props.onRefreshAllPosts()
                  } else {
                    props.onStartHistorySync()
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition ${
                  isCollections
                    ? 'bg-amber-500 hover:bg-amber-600'
                    : isPosts
                      ? 'bg-violet-500 hover:bg-violet-600'
                      : 'bg-rose-500 hover:bg-rose-600'
                }`}
                title={
                  isPosts && historyDone
                    ? '重新扫描全部发布作品并刷新最新点赞、评论、收藏、分享数据'
                    : historyDone
                      ? `全部历史${scopeLabel}已采集完成`
                      : `从上次断点继续采集${scopeLabel}作品`
                }
              >
                <History className="w-3.5 h-3.5" />
                <span>
                  {isPosts && historyDone
                    ? '刷新全部数据'
                    : historyDone
                      ? `${scopeLabel}已同步完`
                      : props.syncState && props.syncState.tailCursor !== '0'
                        ? `继续采集${scopeLabel}`
                        : isCollections
                          ? '采集收藏夹'
                          : isPosts
                            ? '同步全部发布'
                            : '采集历史点赞'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter Row */}
      <div className="px-4 pb-2.5 pt-0.5 flex flex-wrap items-center justify-between gap-2 app-no-drag">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
          <div className="relative flex-1 min-w-[180px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={props.searchInputRef}
              type="text"
              value={props.search}
              onChange={(e) => props.onSearchChange(e.target.value)}
              placeholder="搜索标题或作者… (⌘F)"
              className="w-full pl-8 pr-7 py-1.5 rounded-lg text-xs bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
            />
            {props.search && (
              <button
                type="button"
                onClick={() => props.onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                aria-label="清空搜索"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {props.authorFilter && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400 text-xs font-medium">
              <User className="w-3 h-3" />
              <span className="max-w-[140px] truncate">@{props.authorFilter}</span>
              <button
                type="button"
                onClick={props.onClearAuthorFilter}
                aria-label="清除博主筛选"
                className="hover:text-rose-800 dark:hover:text-rose-200"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}

          {props.categoryFilter && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-xs font-medium">
              <Tag className="w-3 h-3" />
              <span className="max-w-[120px] truncate">{props.categoryFilter}</span>
              <button
                type="button"
                onClick={props.onClearCategoryFilter}
                aria-label="清除分类筛选"
                className="hover:text-sky-900 dark:hover:text-sky-100"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 flex items-center text-xs">
            {(
              [
                ['all', '全部'],
                ['video', '视频'],
                ['gallery', '图集']
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => props.onMediaTypeChange(value)}
                className={`px-2.5 py-1 rounded-md transition ${
                  props.mediaType === value
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={props.sort}
            onChange={(e) => props.onSortChange(e.target.value as SortOrder)}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
          >
            {isPosts ? (
              <>
                <option value="published_desc">发布时间：最新优先</option>
                <option value="published_asc">发布时间：最早优先</option>
                <option value="engagement_desc">综合互动：高 → 低</option>
                <option value="digg_desc">获赞数：高 → 低</option>
                <option value="comment_desc">评论数：高 → 低</option>
                <option value="collect_desc">收藏数：高 → 低</option>
                <option value="share_desc">分享数：高 → 低</option>
                <option value="play_desc">播放量：高 → 低</option>
              </>
            ) : (
              <>
                <option value="liked_desc">{scopeLabel}顺序：最新优先</option>
                <option value="liked_asc">{scopeLabel}顺序：最早优先</option>
                <option value="published_desc">发布时间：最新优先</option>
                <option value="published_asc">发布时间：最早优先</option>
              </>
            )}
          </select>
        </div>
      </div>
    </header>
  )
}
