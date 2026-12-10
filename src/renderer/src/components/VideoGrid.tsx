import { useEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  Bookmark,
  Check,
  ExternalLink,
  Film,
  Heart,
  Images,
  Lock,
  MessageCircle,
  Pin,
  Play,
  Share2,
  Sparkles
} from 'lucide-react'
import type { LibraryScope, TimeDimension, WorkListItem } from '../../../shared/contracts'
import { formatCompactNumber, formatDuration, formatYearMonthDate } from '../utils/format'

interface VideoGridProps {
  scope?: LibraryScope
  items: WorkListItem[]
  dimension: TimeDimension
  hasMore: boolean
  loadingMore: boolean
  selectionMode: boolean
  selectedIds: Set<string>
  onLoadMore: () => void
  onSelectWork: (item: WorkListItem) => void
  onToggleSelect: (awemeId: string, shiftKey: boolean) => void
  onOpenInBrowser: (awemeId: string) => void
}

function getColumnCount(width: number): number {
  if (width >= 1220) return 5
  if (width >= 940) return 4
  if (width >= 660) return 3
  return 2
}

export function VideoGrid(props: VideoGridProps) {
  const parentRef = useRef<HTMLDivElement | null>(null)
  const [cols, setCols] = useState(4)
  const [containerWidth, setContainerWidth] = useState(960)
  const [fallbackCoverIds, setFallbackCoverIds] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const el = parentRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      setContainerWidth(w)
      setCols(getColumnCount(w))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const isPosts = props.scope === 'posts'
  const rowCount = Math.ceil(props.items.length / cols)
  const gap = 14
  const cardWidth = Math.max(140, (containerWidth - 32 - gap * (cols - 1)) / cols)
  const estimatedRowHeight = Math.round(cardWidth * 1.33 + (isPosts ? 94 : 68) + gap)

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan: 3
  })

  const virtualRows = rowVirtualizer.getVirtualItems()
  useEffect(() => {
    const last = virtualRows[virtualRows.length - 1]
    if (!last) return
    if (last.index >= rowCount - 2 && props.hasMore && !props.loadingMore) {
      props.onLoadMore()
    }
  }, [virtualRows, rowCount, props.hasMore, props.loadingMore, props.onLoadMore])

  return (
    <div ref={parentRef} className="flex-1 overflow-y-auto px-4 pt-4 pb-14">
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative'
        }}
      >
        {virtualRows.map((virtualRow) => {
          const startIdx = virtualRow.index * cols
          const rowItems = props.items.slice(startIdx, startIdx + cols)
          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              ref={rowVirtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`
              }}
              className="pb-3.5"
            >
              <div
                className="grid gap-3.5"
                style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              >
                {rowItems.map((item) => {
                  const useRemote = fallbackCoverIds[item.awemeId]
                  const coverSrc = (!useRemote && item.localCoverUrl) || item.coverUrl
                  const displayTs =
                    !isPosts && props.dimension === 'liked' && item.approxLikedAt > 0
                      ? item.approxLikedAt
                      : item.publishedAt
                  const isSelected = props.selectionMode && props.selectedIds.has(item.awemeId)

                  return (
                    <div
                      key={item.awemeId}
                      onClick={(e) => {
                        if (props.selectionMode) {
                          props.onToggleSelect(item.awemeId, e.shiftKey)
                        } else {
                          props.onSelectWork(item)
                        }
                      }}
                      className={`group rounded-xl overflow-hidden bg-zinc-50 dark:bg-zinc-900 border transition cursor-pointer flex flex-col ${
                        isSelected
                          ? 'border-rose-500 ring-2 ring-rose-500/70 shadow-md'
                          : 'border-zinc-200/80 dark:border-zinc-800/80 hover:border-rose-400/70 dark:hover:border-rose-500/60 hover:shadow-md'
                      }`}
                    >
                      <div className="relative aspect-[3/4] bg-zinc-200/70 dark:bg-zinc-800 overflow-hidden">
                        {coverSrc ? (
                          <img
                            src={coverSrc}
                            alt={item.title || '抖音作品封面'}
                            loading="lazy"
                            onError={() => {
                              if (!useRemote && item.localCoverUrl && item.coverUrl) {
                                setFallbackCoverIds((prev) => ({ ...prev, [item.awemeId]: true }))
                              }
                            }}
                            className={`w-full h-full object-cover transition duration-300 ${
                              isSelected ? 'scale-[1.02] brightness-90' : 'group-hover:scale-[1.03]'
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-zinc-400">
                            <Film className="w-8 h-8 opacity-40" />
                          </div>
                        )}

                        {/* Top badges / Selection checkbox */}
                        <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
                          <div className="flex items-center gap-1">
                            {props.selectionMode && (
                              <span
                                className={`w-5 h-5 rounded-full flex items-center justify-center border shadow-xs transition ${
                                  isSelected
                                    ? 'bg-rose-500 border-rose-500 text-white'
                                    : 'bg-black/45 border-white/80 text-transparent backdrop-blur-xs'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                              </span>
                            )}
                            {item.mediaType === 'gallery' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/60 backdrop-blur-xs text-[10px] font-medium text-white">
                                <Images className="w-3 h-3" />
                                <span>图集</span>
                              </span>
                            )}
                            {item.isLive && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-500/85 text-[10px] font-medium text-white">
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>实况</span>
                              </span>
                            )}
                            {isPosts && item.isTop && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-violet-600/90 text-[10px] font-medium text-white">
                                <Pin className="w-2.5 h-2.5" />
                                <span>置顶</span>
                              </span>
                            )}
                            {isPosts && item.privateStatus !== undefined && item.privateStatus > 0 && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-zinc-900/80 text-[10px] font-medium text-zinc-200">
                                <Lock className="w-2.5 h-2.5" />
                                <span>{item.privateStatus === 2 ? '好友' : '私密'}</span>
                              </span>
                            )}
                          </div>

                          {item.status === 'unavailable' && (
                            <span className="px-1.5 py-0.5 rounded-md bg-zinc-900/80 text-[10px] text-amber-300 font-medium">
                              已失效
                            </span>
                          )}
                        </div>

                        {/* Bottom duration / year pill */}
                        <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                          <span className="px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-xs text-[10px] text-white/95 tabular-nums">
                            {formatYearMonthDate(displayTs)}
                          </span>
                          {item.durationMs > 0 && item.mediaType === 'video' && (
                            <span className="px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-xs text-[10px] text-white/95 tabular-nums">
                              {formatDuration(item.durationMs)}
                            </span>
                          )}
                        </div>

                        {/* Hover action overlay */}
                        <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                          {props.selectionMode ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                props.onSelectWork(item)
                              }}
                              title="预览播放该作品"
                              className="w-9 h-9 rounded-full bg-white/90 text-zinc-900 hover:bg-white flex items-center justify-center shadow-lg transition"
                            >
                              <Play className="w-4 h-4 fill-current ml-0.5" />
                            </button>
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-white/90 text-zinc-900 flex items-center justify-center shadow-lg">
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              props.onOpenInBrowser(item.awemeId)
                            }}
                            title="在浏览器中打开抖音原页"
                            className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/65 text-white hover:bg-rose-500 transition"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                        <p className="text-xs font-medium text-zinc-800 dark:text-zinc-100 line-clamp-2 leading-snug">
                          {item.title || '无标题作品'}
                        </p>
                        {isPosts ? (
                          <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-zinc-200/60 dark:border-zinc-800/80 text-[10.5px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                            <span className="inline-flex items-center gap-0.5" title={`获赞 ${item.diggCount}`}>
                              <Heart className="w-3 h-3 text-rose-500" />
                              <span>{formatCompactNumber(item.diggCount)}</span>
                            </span>
                            <span className="inline-flex items-center gap-0.5" title={`评论 ${item.commentCount}`}>
                              <MessageCircle className="w-3 h-3 text-sky-500" />
                              <span>{formatCompactNumber(item.commentCount)}</span>
                            </span>
                            <span className="inline-flex items-center gap-0.5" title={`收藏 ${item.collectCount}`}>
                              <Bookmark className="w-3 h-3 text-amber-500" />
                              <span>{formatCompactNumber(item.collectCount)}</span>
                            </span>
                            <span className="inline-flex items-center gap-0.5" title={`分享 ${item.shareCount}`}>
                              <Share2 className="w-3 h-3 text-emerald-500" />
                              <span>{formatCompactNumber(item.shareCount)}</span>
                            </span>
                            {item.playCount > 0 && (
                              <span className="inline-flex items-center gap-0.5" title={`播放 ${item.playCount}`}>
                                <Play className="w-2.5 h-2.5 text-violet-500" />
                                <span>{formatCompactNumber(item.playCount)}</span>
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span className="truncate">@{item.authorName || '未知作者'}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      {props.loadingMore && (
        <div className="py-4 text-center text-xs text-zinc-400">正在加载更多…</div>
      )}
    </div>
  )
}
