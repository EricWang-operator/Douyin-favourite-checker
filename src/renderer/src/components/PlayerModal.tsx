import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Heart,
  Loader2,
  MessageCircle,
  Play,
  Share2,
  Sparkles,
  Tag,
  Trash2,
  X
} from 'lucide-react'
import type { LibraryScope, MediaDetail, WorkListItem } from '../../../shared/contracts'
import { formatCompactNumber, formatYearMonthDate } from '../utils/format'

interface PlayerModalProps {
  accountId: string
  scope: LibraryScope
  item: WorkListItem
  hasPrev: boolean
  hasNext: boolean
  playbackRate: number
  batchBusy: boolean
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onPlaybackRateChange: (rate: number) => void
  onOpenInBrowser: (awemeId: string) => void
  onRemoveSingle: (awemeId: string) => void
}

export function PlayerModal(props: PlayerModalProps) {
  const [detail, setDetail] = useState<MediaDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [videoIdx, setVideoIdx] = useState(0)
  const [slideIdx, setSlideIdx] = useState(0)
  const [playLive, setPlayLive] = useState(true)
  const [copied, setCopied] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const isPosts = props.scope === 'posts'
  const actionLabel = props.scope === 'collections' ? '取消收藏' : '取消喜欢'
  const timeLabel = props.scope === 'collections' ? '收藏时间' : '点赞时间'
  const hasMetrics =
    isPosts ||
    (props.item.metricsUpdatedAt !== null &&
      props.item.diggCount +
        props.item.commentCount +
        props.item.collectCount +
        props.item.shareCount +
        props.item.playCount >
        0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setDetail(null)
    setVideoIdx(0)
    setSlideIdx(0)
    setConfirmRemove(false)

    window.dfc
      .resolveMedia(props.accountId, props.item.awemeId)
      .then((res) => {
        if (!active) return
        setDetail(res)
        if (res.unavailableReason) {
          setError(res.unavailableReason)
        }
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : '加载播放地址失败，可尝试在浏览器中打开原作品')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [props.accountId, props.item.awemeId])

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = props.playbackRate
    }
  }, [props.playbackRate, detail, videoIdx])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        props.onClose()
      } else if (e.key === 'ArrowLeft') {
        if (detail?.mediaType === 'gallery' && slideIdx > 0) {
          setSlideIdx((i) => i - 1)
        } else if (props.hasPrev) {
          props.onPrev()
        }
      } else if (e.key === 'ArrowRight') {
        if (detail?.mediaType === 'gallery' && slideIdx < detail.images.length - 1) {
          setSlideIdx((i) => i + 1)
        } else if (props.hasNext) {
          props.onNext()
        }
      } else if (e.key === 'ArrowUp' && props.hasPrev) {
        props.onPrev()
      } else if (e.key === 'ArrowDown' && props.hasNext) {
        props.onNext()
      } else if (e.key === ' ') {
        e.preventDefault()
        const v = videoRef.current
        if (v) {
          if (v.paused) void v.play()
          else v.pause()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props, detail, slideIdx])

  const copyLink = async () => {
    const url = `https://www.douyin.com/video/${props.item.awemeId}`
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  const currentVideoUrl = detail?.videos[videoIdx] ?? null
  const currentSlide = detail?.images[slideIdx] ?? null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6"
      onClick={props.onClose}
    >
      <div
        className="w-full max-w-5xl h-[85vh] rounded-2xl bg-zinc-950 border border-zinc-800 shadow-2xl overflow-hidden flex flex-col md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left: Media Stage */}
        <div className="flex-1 bg-black relative flex items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-zinc-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
              <span>正在获取最新播放地址…</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center max-w-sm">
              <AlertCircle className="w-8 h-8 text-amber-400" />
              <p className="text-xs text-zinc-300 leading-relaxed">{error}</p>
              <button
                type="button"
                onClick={() => props.onOpenInBrowser(props.item.awemeId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-medium hover:bg-rose-600 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>在浏览器打开原作品</span>
              </button>
            </div>
          ) : detail?.mediaType === 'gallery' && currentSlide ? (
            <div className="w-full h-full flex items-center justify-center relative">
              {playLive && currentSlide.liveUrl ? (
                <video
                  key={currentSlide.liveUrl}
                  src={currentSlide.liveUrl}
                  autoPlay
                  loop
                  playsInline
                  controls
                  className="max-w-full max-h-full object-contain"
                />
              ) : (
                <img
                  src={currentSlide.url}
                  alt={`图集 ${slideIdx + 1}`}
                  className="max-w-full max-h-full object-contain"
                />
              )}

              {detail.musicUrl && (
                <audio ref={audioRef} src={detail.musicUrl} autoPlay loop className="hidden" />
              )}

              {detail.images.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={slideIdx === 0}
                    onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/50 text-white hover:bg-black/80 disabled:opacity-30"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    disabled={slideIdx >= detail.images.length - 1}
                    onClick={() => setSlideIdx((i) => Math.min(detail.images.length - 1, i + 1))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/50 text-white hover:bg-black/80 disabled:opacity-30"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-black/60 text-white text-[11px] tabular-nums">
                    {slideIdx + 1} / {detail.images.length}
                  </div>
                </>
              )}

              {currentSlide.liveUrl && (
                <button
                  type="button"
                  onClick={() => setPlayLive((v) => !v)}
                  className="absolute top-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 text-white text-[11px] hover:bg-black/80"
                >
                  <Sparkles className="w-3 h-3 text-rose-400" />
                  <span>{playLive ? '实况动态' : '静态图片'}</span>
                </button>
              )}
            </div>
          ) : currentVideoUrl ? (
            <video
              ref={videoRef}
              key={currentVideoUrl}
              src={currentVideoUrl}
              controls
              autoPlay
              loop
              playsInline
              onError={() => {
                if (detail && videoIdx + 1 < detail.videos.length) {
                  setVideoIdx((i) => i + 1)
                } else {
                  setError('视频流加载失败，可能链接已受限，请在浏览器中打开原作品')
                }
              }}
              className="max-w-full max-h-full"
            />
          ) : (
            <div className="text-xs text-zinc-400">未找到可播放的媒体流</div>
          )}

          {/* Prev / Next work buttons */}
          {props.hasPrev && (
            <button
              type="button"
              onClick={props.onPrev}
              title="上一条 (↑)"
              className="absolute left-3 top-3 p-1.5 rounded-lg bg-black/50 text-white/90 hover:bg-black/80 text-xs flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>上一条</span>
            </button>
          )}
          {props.hasNext && (
            <button
              type="button"
              onClick={props.onNext}
              title="下一条 (↓)"
              className="absolute right-3 top-3 p-1.5 rounded-lg bg-black/50 text-white/90 hover:bg-black/80 text-xs flex items-center gap-1"
            >
              <span>下一条</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Right: Metadata & Controls */}
        <div className="w-full md:w-80 shrink-0 border-t md:border-t-0 md:border-l border-zinc-800 p-4 flex flex-col justify-between bg-zinc-900/70 text-zinc-100">
          <div className="space-y-4 overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-rose-400 truncate">
                  @{props.item.authorName || '未知作者'}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 space-y-0.5">
                  <div>作品发布：{formatYearMonthDate(props.item.publishedAt)}</div>
                  {!isPosts && props.item.approxLikedAt > 0 && (
                    <div>
                      {timeLabel}（{props.item.likedAtSource === 'cursor_ms' ? '游标估算' : '按发布兜底'}）：
                      {formatYearMonthDate(props.item.approxLikedAt)}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={props.onClose}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
                aria-label="关闭播放器"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {props.item.category && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 text-[11px]">
                <Tag className="w-3 h-3 text-rose-400" />
                <span>{props.item.category}</span>
              </div>
            )}

            <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap break-words">
              {props.item.title || '无标题作品'}
            </p>

            {hasMetrics && (
              <div className="pt-2 border-t border-zinc-800 space-y-2">
                <div className="text-[11px] text-zinc-400">作品互动数据</div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-800/70 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <Heart className="w-3 h-3 text-rose-400" />
                      获赞
                    </span>
                    <span className="font-semibold text-zinc-100">
                      {formatCompactNumber(props.item.diggCount)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-800/70 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <MessageCircle className="w-3 h-3 text-sky-400" />
                      评论
                    </span>
                    <span className="font-semibold text-zinc-100">
                      {formatCompactNumber(props.item.commentCount)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-800/70 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <Bookmark className="w-3 h-3 text-amber-400" />
                      收藏
                    </span>
                    <span className="font-semibold text-zinc-100">
                      {formatCompactNumber(props.item.collectCount)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-800/70 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-zinc-400">
                      <Share2 className="w-3 h-3 text-emerald-400" />
                      分享
                    </span>
                    <span className="font-semibold text-zinc-100">
                      {formatCompactNumber(props.item.shareCount)}
                    </span>
                  </div>
                  {props.item.playCount > 0 && (
                    <div className="col-span-2 px-2.5 py-1.5 rounded-lg bg-zinc-800/70 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-zinc-400">
                        <Play className="w-3 h-3 text-violet-400" />
                        播放量
                      </span>
                      <span className="font-semibold text-zinc-100">
                        {formatCompactNumber(props.item.playCount)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {detail?.mediaType === 'video' && (
              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                <div className="text-[11px] text-zinc-400">倍速播放</div>
                <div className="flex items-center gap-1">
                  {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => props.onPlaybackRateChange(r)}
                      className={`px-2 py-1 rounded-md text-[11px] tabular-nums transition ${
                        props.playbackRate === r
                          ? 'bg-rose-500 text-white font-medium'
                          : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      {r}x
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-zinc-800 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? '已复制链接' : '复制原链接'}</span>
              </button>
              <button
                type="button"
                onClick={() => props.onOpenInBrowser(props.item.awemeId)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs bg-rose-500 hover:bg-rose-600 text-white font-medium transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>浏览器打开</span>
              </button>
            </div>

            {!isPosts &&
              (!confirmRemove ? (
                <button
                  type="button"
                  disabled={props.batchBusy}
                  onClick={() => setConfirmRemove(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-zinc-800/80 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 disabled:opacity-40 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{actionLabel}此作品</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(false)}
                    className="px-3 py-1.5 rounded-lg text-xs bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRemove(false)
                      props.onRemoveSingle(props.item.awemeId)
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs bg-rose-600 text-white font-medium hover:bg-rose-700 transition"
                  >
                    确认{actionLabel}
                  </button>
                </div>
              ))}

            <div className="text-[10px] text-zinc-500 text-center">
              快捷键：空格 暂停/继续 · ↑/↓ 切换上下条 · Esc 关闭
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
