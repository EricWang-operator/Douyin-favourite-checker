import type { RefObject } from 'react'
import {
  History,
  Pause,
  RefreshCw,
  Search,
  Shuffle,
  X
} from 'lucide-react'
import type {
  MediaType,
  SortOrder,
  SyncSpeed,
  SyncState,
  TimeDimension
} from '../../../shared/contracts'

interface ToolbarProps {
  heading: string
  totalMatching: number
  search: string
  searchInputRef: RefObject<HTMLInputElement | null>
  mediaType: 'all' | MediaType
  sort: SortOrder
  dimension: TimeDimension
  syncSpeed: SyncSpeed
  syncState: SyncState | null
  hasAccount: boolean
  onSearchChange: (val: string) => void
  onMediaTypeChange: (val: 'all' | MediaType) => void
  onSortChange: (val: SortOrder) => void
  onSyncSpeedChange: (speed: SyncSpeed) => void
  onRandomPick: () => void
  onStartHeadSync: () => void
  onStartHistorySync: () => void
  onPauseSync: () => void
}

export function Toolbar(props: ToolbarProps) {
  const isRunning = props.syncState?.status === 'running'
  const historyDone = props.syncState?.historyDone ?? false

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
                disabled={!props.hasAccount}
                onClick={props.onStartHeadSync}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="增量检查顶部最新点赞"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>更新最新</span>
              </button>
              <button
                type="button"
                disabled={!props.hasAccount || historyDone}
                onClick={props.onStartHistorySync}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500 text-white hover:bg-rose-600 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs transition"
                title={
                  historyDone
                    ? '全部历史点赞已采集完成'
                    : '从上次断点继续往更早年份采集'
                }
              >
                <History className="w-3.5 h-3.5" />
                <span>
                  {historyDone
                    ? '历史已同步完'
                    : props.syncState && props.syncState.tailCursor !== '0'
                      ? '继续采集历史'
                      : '采集历史点赞'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter Row */}
      <div className="px-4 pb-2.5 pt-0.5 flex flex-wrap items-center justify-between gap-2 app-no-drag">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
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
            <option value="liked_desc">点赞顺序：最新优先</option>
            <option value="liked_asc">点赞顺序：最早优先</option>
            <option value="published_desc">发布时间：最新优先</option>
            <option value="published_asc">发布时间：最早优先</option>
          </select>
        </div>
      </div>
    </header>
  )
}
