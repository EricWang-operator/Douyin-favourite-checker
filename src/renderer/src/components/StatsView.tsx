import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart2,
  BarChart3,
  Bookmark,
  Calendar,
  Clock,
  Film,
  Heart,
  Info,
  List,
  PieChart,
  RefreshCw,
  TrendingUp,
  Users
} from 'lucide-react'
import { UNCATEGORIZED_LABEL } from '../../../shared/categories'
import type {
  AnalyticsSummary,
  AuthorStatItem,
  CategoryStatItem,
  LibraryScope,
  PublishedAnalyticsSummary,
  TimeDimension,
  YearlyTrendPoint
} from '../../../shared/contracts'
import { PublishedStatsPanel } from './PublishedStatsPanel'

interface StatsViewProps {
  activeTab: 'library' | 'published'
  onChangeTab: (tab: 'library' | 'published') => void
  analytics: AnalyticsSummary | null
  publishedAnalytics: PublishedAnalyticsSummary | null
  loading: boolean
  publishedLoading: boolean
  dimension: TimeDimension
  hasAccount: boolean
  onChangeDimension: (dim: TimeDimension) => void
  onRefresh: () => void
  onRefreshPublished: () => void
  onDrillDownAuthor: (authorName: string, scope: LibraryScope) => void
  onDrillDownYear: (year: number, scope: LibraryScope) => void
  onDrillDownCategory: (category: string, scope: LibraryScope) => void
  onPlayPublishedPost: (awemeId: string) => void
  onDrillDownPublishedPeriod: (year: number, month: number | null) => void
  onDrillDownPublishedCategory: (category: string) => void
  onStartSyncPosts: () => void
  onGoToSync: (scope: LibraryScope) => void
}

const CATEGORY_PALETTE = [
  '#f43f5e', // rose
  '#f59e0b', // amber
  '#0ea5e9', // sky
  '#10b981', // emerald
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#14b8a6', // teal
  '#f97316', // orange
  '#6366f1', // indigo
  '#84cc16' // lime
]

function categoryColor(label: string, idx: number): string {
  if (label === UNCATEGORIZED_LABEL) return '#94a3b8'
  return CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length]!
}

function niceAxisMax(maxVal: number): number {
  if (maxVal <= 5) return Math.max(4, maxVal)
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)))
  const normalized = maxVal / magnitude
  const step = normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return Math.ceil((step * magnitude) / 4) * 4
}

function formatAxisNumber(n: number): string {
  if (n >= 10000) {
    const val = n / 10000
    return `${Number.isInteger(val) ? val : val.toFixed(1)}万`
  }
  return n.toLocaleString()
}

function formatCount(n: number): string {
  return n.toLocaleString()
}

function formatPct(n: number): string {
  return `${n.toFixed(1)}%`
}

function truncateLabel(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return text.slice(0, maxChars - 1) + '…'
}

interface YearlyLineChartProps {
  points: YearlyTrendPoint[]
  mode: 'both' | 'likes' | 'collections'
  onSelectYear: (year: number, scope: LibraryScope) => void
}

function YearlyLineChart({ points, mode, onSelectYear }: YearlyLineChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(720)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = () => setWidth(Math.max(360, el.clientWidth))
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  if (points.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-xs text-zinc-400">
        暂无可用于按年趋势统计的有效时间戳记录
      </div>
    )
  }

  const height = 250
  const pad = { top: 28, right: 28, bottom: 36, left: 56 }
  const innerW = Math.max(120, width - pad.left - pad.right)
  const innerH = height - pad.top - pad.bottom

  const showLikes = mode === 'both' || mode === 'likes'
  const showCollections = mode === 'both' || mode === 'collections'

  const rawMax = Math.max(
    1,
    ...points.map((p) =>
      Math.max(showLikes ? p.likedCount : 0, showCollections ? p.collectedCount : 0)
    )
  )
  const yMax = niceAxisMax(rawMax)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t))

  const xAt = (i: number) =>
    points.length === 1 ? pad.left + innerW / 2 : pad.left + (i / (points.length - 1)) * innerW
  const yAt = (v: number) => pad.top + innerH - (v / yMax) * innerH

  const buildPath = (getter: (p: YearlyTrendPoint) => number) =>
    points
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(getter(p)).toFixed(1)}`)
      .join(' ')

  const buildArea = (getter: (p: YearlyTrendPoint) => number) => {
    if (points.length === 1) return ''
    const line = buildPath(getter)
    const baseline = pad.top + innerH
    return `${line} L ${xAt(points.length - 1).toFixed(1)} ${baseline.toFixed(1)} L ${xAt(0).toFixed(1)} ${baseline.toFixed(1)} Z`
  }

  const likesPath = showLikes ? buildPath((p) => p.likedCount) : ''
  const likesArea = showLikes ? buildArea((p) => p.likedCount) : ''
  const collectionsPath = showCollections ? buildPath((p) => p.collectedCount) : ''
  const collectionsArea = showCollections ? buildArea((p) => p.collectedCount) : ''

  const hovered = hoveredIdx !== null ? points[hoveredIdx] ?? null : null
  const prevHovered = hoveredIdx !== null && hoveredIdx > 0 ? points[hoveredIdx - 1] ?? null : null

  return (
    <div ref={containerRef} className="relative w-full select-none">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="每年点赞与收藏视频总数折线图"
        className="w-full overflow-visible"
      >
        <defs>
          <linearGradient id="dfc-likes-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="dfc-cols-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.20" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines & Y ticks */}
        {ticks.map((tick, idx) => {
          const y = yAt(tick)
          return (
            <g key={`${tick}-${idx}`}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                className="stroke-zinc-200/80 dark:stroke-zinc-800"
                strokeDasharray={idx === 0 ? undefined : '3 3'}
                strokeWidth={1}
              />
              <text
                x={pad.left - 10}
                y={y + 3.5}
                textAnchor="end"
                className="fill-zinc-400 dark:fill-zinc-500 text-[10px] tabular-nums"
              >
                {formatAxisNumber(tick)}
              </text>
            </g>
          )
        })}

        {/* Area fills */}
        {likesArea && <path d={likesArea} fill="url(#dfc-likes-grad)" />}
        {collectionsArea && <path d={collectionsArea} fill="url(#dfc-cols-grad)" />}

        {/* Trend lines */}
        {likesPath && (
          <path
            d={likesPath}
            fill="none"
            stroke="#f43f5e"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {collectionsPath && (
          <path
            d={collectionsPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={2.25}
            strokeDasharray="6 3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Hover crosshair */}
        {hoveredIdx !== null && (
          <line
            x1={xAt(hoveredIdx)}
            x2={xAt(hoveredIdx)}
            y1={pad.top}
            y2={pad.top + innerH}
            className="stroke-zinc-300 dark:stroke-zinc-700"
            strokeWidth={1}
            strokeDasharray="2 2"
          />
        )}

        {/* Nodes, direct labels, and interactive hit columns */}
        {points.map((p, i) => {
          const cx = xAt(i)
          const ly = yAt(p.likedCount)
          const cy = yAt(p.collectedCount)
          const isHovered = hoveredIdx === i
          const colW = points.length > 1 ? innerW / (points.length - 1) : innerW
          const tooClose = showLikes && showCollections && Math.abs(ly - cy) < 18
          const targetScope: LibraryScope =
            mode === 'collections' || (mode === 'both' && p.likedCount === 0 && p.collectedCount > 0)
              ? 'collections'
              : 'likes'

          return (
            <g key={p.year}>
              <text
                x={cx}
                y={height - 10}
                textAnchor="middle"
                className={`text-[11px] tabular-nums transition ${
                  isHovered
                    ? 'fill-zinc-900 dark:fill-zinc-100 font-semibold'
                    : 'fill-zinc-500 dark:fill-zinc-400'
                }`}
              >
                {p.year}
              </text>

              {showLikes && (
                <>
                  <circle
                    cx={cx}
                    cy={ly}
                    r={isHovered ? 5.5 : 4}
                    fill="#f43f5e"
                    className="stroke-white dark:stroke-zinc-950"
                    strokeWidth={2}
                  />
                  {(points.length <= 10 || isHovered) && p.likedCount > 0 && (
                    <text
                      x={cx}
                      y={tooClose && ly >= cy ? ly + 15 : ly - 9}
                      textAnchor="middle"
                      className="fill-rose-600 dark:fill-rose-400 text-[10px] font-medium tabular-nums"
                    >
                      {formatCount(p.likedCount)}
                    </text>
                  )}
                </>
              )}

              {showCollections && (
                <>
                  <rect
                    x={cx - (isHovered ? 4.5 : 3.5)}
                    y={cy - (isHovered ? 4.5 : 3.5)}
                    width={isHovered ? 9 : 7}
                    height={isHovered ? 9 : 7}
                    rx={1.5}
                    transform={`rotate(45 ${cx} ${cy})`}
                    fill="#fff"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    className="dark:fill-zinc-950"
                  />
                  {(points.length <= 10 || isHovered) && p.collectedCount > 0 && (
                    <text
                      x={cx}
                      y={tooClose && cy > ly ? cy + 16 : cy - 10}
                      textAnchor="middle"
                      className="fill-amber-600 dark:fill-amber-400 text-[10px] font-medium tabular-nums"
                    >
                      {formatCount(p.collectedCount)}
                    </text>
                  )}
                </>
              )}

              <rect
                x={Math.max(pad.left - 12, cx - colW / 2)}
                y={pad.top - 10}
                width={Math.max(24, colW)}
                height={innerH + 34}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
                onClick={() => onSelectYear(p.year, targetScope)}
              >
                <title>
                  {p.year} 年 · 点赞 {formatCount(p.likedCount)} 条 · 收藏{' '}
                  {formatCount(p.collectedCount)} 条（点击查看该年作品）
                </title>
              </rect>
            </g>
          )
        })}
      </svg>

      {hovered && hoveredIdx !== null && (
        <div
          className="pointer-events-none absolute top-1 px-3 py-2 rounded-xl bg-zinc-900/92 dark:bg-zinc-800/95 text-white text-[11px] shadow-lg border border-white/10 space-y-1 transition-all"
          style={{
            left:
              xAt(hoveredIdx) > width * 0.65
                ? `${Math.max(12, xAt(hoveredIdx) - 195)}px`
                : `${Math.min(width - 200, xAt(hoveredIdx) + 14)}px`
          }}
        >
          <div className="font-semibold text-zinc-100 flex items-center justify-between gap-4">
            <span>{hovered.year} 年</span>
            <span className="text-[10px] text-zinc-400 font-normal">点击下钻</span>
          </div>
          {showLikes && (
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                点赞
              </span>
              <span className="font-semibold">
                {formatCount(hovered.likedCount)} 条
                {prevHovered && prevHovered.likedCount > 0 && (
                  <span className="ml-1 text-[10px] text-zinc-400 font-normal">
                    ({hovered.likedCount >= prevHovered.likedCount ? '+' : ''}
                    {Math.round(
                      ((hovered.likedCount - prevHovered.likedCount) / prevHovered.likedCount) * 100
                    )}
                    %)
                  </span>
                )}
              </span>
            </div>
          )}
          {showCollections && (
            <div className="flex items-center justify-between gap-4 tabular-nums">
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2 h-2 rotate-45 border border-amber-400 bg-zinc-900" />
                收藏
              </span>
              <span className="font-semibold">{formatCount(hovered.collectedCount)} 条</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface AuthorsColumnChartProps {
  authors: AuthorStatItem[]
  scope: 'likes' | 'collections' | 'combined'
  denominator: number
  onSelectAuthor: (authorName: string, scope: LibraryScope) => void
}

function AuthorsColumnChart({
  authors,
  scope,
  denominator,
  onSelectAuthor
}: AuthorsColumnChartProps) {
  const scrollWrapRef = useRef<HTMLDivElement | null>(null)
  const [viewportW, setViewportW] = useState(520)
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  useEffect(() => {
    const el = scrollWrapRef.current
    if (!el) return
    const update = () => setViewportW(Math.max(260, el.clientWidth))
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  const valueOf = (a: AuthorStatItem) =>
    scope === 'likes' ? a.likedCount : scope === 'collections' ? a.collectedCount : a.totalUniqueCount

  const rawMax = Math.max(1, ...authors.map(valueOf))
  const yMax = niceAxisMax(rawMax)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t))

  const height = 340
  const padTop = 26
  const padBottom = 94
  const padRight = 16
  const plotH = height - padTop - padBottom
  const yAxisW = 46

  const minStep = 50
  const chartW = Math.max(viewportW, authors.length * minStep + padRight + 12)
  const step = (chartW - padRight - 12) / Math.max(1, authors.length)
  const barW = Math.min(30, Math.max(16, Math.floor(step * 0.54)))

  const yAt = (v: number) => padTop + plotH - (v / yMax) * plotH
  const hovered = hoveredIdx !== null ? authors[hoveredIdx] ?? null : null
  const hoveredVal = hovered ? valueOf(hovered) : 0
  const hoveredShare = hovered ? (hoveredVal / denominator) * 100 : 0

  return (
    <div className="space-y-2 select-none">
      {/* Subtle fixed hover readout bar so long creator names never clip */}
      <div className="min-h-[24px] px-2.5 py-1 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 flex items-center justify-between gap-2 text-[11px]">
        {hovered ? (
          <>
            <span className="font-medium text-zinc-800 dark:text-zinc-100 truncate">
              #{hoveredIdx! + 1} @{hovered.authorName}
            </span>
            <span className="shrink-0 tabular-nums text-zinc-600 dark:text-zinc-300 flex items-center gap-2.5">
              {scope === 'combined' ? (
                <>
                  <span>
                    去重 <strong className="text-zinc-900 dark:text-zinc-100">{formatCount(hovered.totalUniqueCount)}</strong> 条
                  </span>
                  <span className="text-rose-500">赞 {formatCount(hovered.likedCount)}</span>
                  <span className="text-amber-500">藏 {formatCount(hovered.collectedCount)}</span>
                </>
              ) : (
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatCount(hoveredVal)} 条
                </span>
              )}
              <span className="text-zinc-400">占比 {formatPct(hoveredShare)}</span>
            </span>
          </>
        ) : (
          <span className="text-zinc-400">
            悬停柱子查看详情，点击可跳转筛选该博主作品
            {chartW > viewportW ? ' · 支持左右滚动查看更多' : ''}
          </span>
        )}
      </div>

      {/* Pinned Y-axis + Horizontally Scrollable Columns */}
      <div className="flex items-start w-full">
        <svg
          width={yAxisW}
          height={height}
          aria-hidden="true"
          className="shrink-0 overflow-visible"
        >
          {ticks.map((tick, idx) => {
            const y = yAt(tick)
            return (
              <text
                key={`${tick}-${idx}`}
                x={yAxisW - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-zinc-400 dark:fill-zinc-500 text-[10px] tabular-nums"
              >
                {formatAxisNumber(tick)}
              </text>
            )
          })}
        </svg>

        <div ref={scrollWrapRef} className="flex-1 min-w-0 overflow-x-auto pb-1">
          <svg
            width={chartW}
            height={height}
            role="img"
            aria-label="博主视频数量柱状图"
            className="block"
          >
            {/* Gridlines */}
            {ticks.map((tick, idx) => {
              const y = yAt(tick)
              return (
                <line
                  key={`${tick}-${idx}`}
                  x1={0}
                  x2={chartW - padRight}
                  y1={y}
                  y2={y}
                  className="stroke-zinc-200/80 dark:stroke-zinc-800"
                  strokeDasharray={idx === 0 ? undefined : '3 3'}
                  strokeWidth={1}
                />
              )
            })}

            {authors.map((author, idx) => {
              const val = valueOf(author)
              const cx = 6 + step * (idx + 0.5)
              const bx = cx - barW / 2
              const totalH = Math.max(3, (val / yMax) * plotH)
              const by = padTop + plotH - totalH
              const isHovered = hoveredIdx === idx
              const isDimmed = hoveredIdx !== null && !isHovered
              const drillScope: LibraryScope =
                scope === 'collections' ||
                (scope === 'combined' && author.likedCount === 0 && author.collectedCount > 0)
                  ? 'collections'
                  : 'likes'

              const combinedSum = Math.max(1, author.likedCount + author.collectedCount)
              const likesSegH =
                scope === 'combined'
                  ? Math.round((author.likedCount / combinedSum) * totalH)
                  : totalH
              const colSegH = scope === 'combined' ? Math.max(0, totalH - likesSegH) : 0

              return (
                <g
                  key={`${author.authorName}-${idx}`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSelectAuthor(author.authorName, drillScope)}
                >
                  {/* Subtle hover column backdrop */}
                  {isHovered && (
                    <rect
                      x={cx - step / 2 + 2}
                      y={padTop - 16}
                      width={Math.max(barW + 8, step - 4)}
                      height={plotH + 20}
                      rx={8}
                      className="fill-zinc-100/80 dark:fill-zinc-800/50"
                    />
                  )}

                  {/* Bar */}
                  {scope === 'combined' && author.likedCount > 0 && author.collectedCount > 0 ? (
                    <g opacity={isDimmed ? 0.45 : 1} className="transition-opacity">
                      {colSegH > 0 && (
                        <rect
                          x={bx}
                          y={by}
                          width={barW}
                          height={colSegH + 2}
                          rx={5}
                          fill="#f59e0b"
                        />
                      )}
                      <rect
                        x={bx}
                        y={by + colSegH}
                        width={barW}
                        height={likesSegH}
                        rx={colSegH > 0 ? 2 : 5}
                        fill="#f43f5e"
                      />
                    </g>
                  ) : (
                    <rect
                      x={bx}
                      y={by}
                      width={barW}
                      height={totalH}
                      rx={5}
                      fill={scope === 'collections' ? '#f59e0b' : '#f43f5e'}
                      opacity={isDimmed ? 0.45 : 1}
                      className="transition-opacity"
                    />
                  )}

                  {/* Direct count label above bar */}
                  <text
                    x={cx}
                    y={by - 6}
                    textAnchor="middle"
                    className={`text-[10px] tabular-nums transition ${
                      isHovered
                        ? 'fill-zinc-900 dark:fill-zinc-100 font-semibold'
                        : 'fill-zinc-500 dark:fill-zinc-400 font-medium'
                    }`}
                  >
                    {formatCount(val)}
                  </text>

                  {/* Rotated creator name label */}
                  <text
                    x={cx}
                    y={padTop + plotH + 14}
                    textAnchor="end"
                    transform={`rotate(-35 ${cx} ${padTop + plotH + 14})`}
                    className={`text-[10.5px] transition ${
                      isHovered
                        ? 'fill-rose-600 dark:fill-rose-400 font-semibold'
                        : 'fill-zinc-600 dark:fill-zinc-400'
                    }`}
                  >
                    {truncateLabel(author.authorName, 8)}
                  </text>

                  {/* Invisible full-column click target */}
                  <rect
                    x={cx - step / 2}
                    y={padTop - 18}
                    width={step}
                    height={plotH + padBottom}
                    fill="transparent"
                  >
                    <title>
                      @{author.authorName}：{formatCount(val)} 条（{formatPct((val / denominator) * 100)}）
                    </title>
                  </rect>
                </g>
              )
            })}
          </svg>
        </div>
      </div>
    </div>
  )
}

interface CategoryDonutProps {
  items: CategoryStatItem[]
  totalCount: number
  onSelectCategory: (category: string) => void
}

function CategoryDonut({ items, totalCount, onSelectCategory }: CategoryDonutProps) {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null)

  const displaySlices = useMemo(() => {
    if (items.length <= 9) return items
    const top = items.slice(0, 8)
    const rest = items.slice(8)
    const restCount = rest.reduce((sum, x) => sum + x.count, 0)
    const restPct = totalCount > 0 ? Math.round((restCount / totalCount) * 1000) / 10 : 0
    return [
      ...top,
      {
        category: '更多其他类别',
        count: restCount,
        percentage: restPct,
        videoTagCount: rest.reduce((s, x) => s + x.videoTagCount, 0),
        inferredCount: rest.reduce((s, x) => s + x.inferredCount, 0)
      }
    ]
  }, [items, totalCount])

  if (displaySlices.length === 0 || totalCount === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-zinc-400">
        当前范围暂无分类数据
      </div>
    )
  }

  const size = 176
  const strokeWidth = 24
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const activeItem =
    (hoveredCat ? displaySlices.find((s) => s.category === hoveredCat) : null) ?? displaySlices[0]!

  let offsetAcc = 0
  const arcs = displaySlices.map((item, idx) => {
    const ratio = item.count / totalCount
    const segLen = Math.max(2, ratio * circumference)
    const dashOffset = -offsetAcc
    offsetAcc += ratio * circumference
    return {
      item,
      color: item.category === '更多其他类别' ? '#94a3b8' : categoryColor(item.category, idx),
      dashArray: `${Math.max(1, segLen - 1.5)} ${circumference}`,
      dashOffset
    }
  })

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label="视频内容类型比例环形图"
          className="-rotate-90"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            className="stroke-zinc-100 dark:stroke-zinc-800"
            strokeWidth={strokeWidth}
          />
          {arcs.map(({ item, color, dashArray, dashOffset }) => {
            const isHovered = hoveredCat === item.category
            const isDimmed = hoveredCat !== null && !isHovered
            const clickable = item.category !== '更多其他类别'
            return (
              <circle
                key={item.category}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={color}
                strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                strokeDasharray={dashArray}
                strokeDashoffset={dashOffset}
                opacity={isDimmed ? 0.35 : 1}
                className={`transition-all duration-200 ${clickable ? 'cursor-pointer' : ''}`}
                onMouseEnter={() => setHoveredCat(item.category)}
                onMouseLeave={() => setHoveredCat(null)}
                onClick={() => clickable && onSelectCategory(item.category)}
              >
                <title>
                  {item.category}：{formatCount(item.count)} 条（{formatPct(item.percentage)}）
                </title>
              </circle>
            )
          })}
        </svg>

        {/* Center KPI */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-5">
          <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tabular-nums leading-tight">
            {formatPct(activeItem.percentage)}
          </div>
          <div className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 truncate max-w-[100px] mt-0.5">
            {activeItem.category}
          </div>
          <div className="text-[10px] text-zinc-400 tabular-nums">
            {formatCount(activeItem.count)} 条
          </div>
        </div>
      </div>

      {/* Full-width Synchronized Breakdown List with crisp aligned tabular columns */}
      <div className="w-full space-y-1 max-h-56 overflow-y-auto pr-1">
        {displaySlices.map((item, idx) => {
          const color =
            item.category === '更多其他类别' ? '#94a3b8' : categoryColor(item.category, idx)
          const isHovered = hoveredCat === item.category
          const clickable = item.category !== '更多其他类别'
          return (
            <button
              key={item.category}
              type="button"
              disabled={!clickable}
              onMouseEnter={() => setHoveredCat(item.category)}
              onMouseLeave={() => setHoveredCat(null)}
              onClick={() => clickable && onSelectCategory(item.category)}
              className={`w-full flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg text-xs transition ${
                isHovered
                  ? 'bg-zinc-100 dark:bg-zinc-800/90'
                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
              } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <span className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="truncate text-zinc-800 dark:text-zinc-100 font-medium text-left">
                  {item.category}
                </span>
              </span>
              <span className="flex items-center gap-3 shrink-0 tabular-nums">
                <span className="text-zinc-500 dark:text-zinc-400 text-[11px] text-right min-w-[66px]">
                  {formatCount(item.count)} 条
                </span>
                <span className="w-12 text-right font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatPct(item.percentage)}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function StatsView(props: StatsViewProps) {
  const [trendMode, setTrendMode] = useState<'both' | 'likes' | 'collections'>('both')
  const [authorScope, setAuthorScope] = useState<'likes' | 'collections' | 'combined'>('likes')
  const [authorChartType, setAuthorChartType] = useState<'list' | 'bar'>('list')
  const [authorLimit, setAuthorLimit] = useState<15 | 30 | 50>(15)
  const [categoryTab, setCategoryTab] = useState<'topic' | 'media'>('topic')
  const [categoryScope, setCategoryScope] = useState<'combined' | 'likes' | 'collections'>('combined')

  const data = props.analytics

  const authorsList: AuthorStatItem[] = useMemo(() => {
    if (!data) return []
    const src =
      authorScope === 'likes'
        ? data.topAuthorsByLikes
        : authorScope === 'collections'
          ? data.topAuthorsByCollections
          : data.topAuthorsCombined
    return src.slice(0, authorLimit)
  }, [data, authorScope, authorLimit])

  const authorDenominator = useMemo(() => {
    if (!data) return 1
    if (authorScope === 'likes') return Math.max(1, data.totals.likedCount)
    if (authorScope === 'collections') return Math.max(1, data.totals.collectedCount)
    return Math.max(1, data.totals.uniqueWorksCount)
  }, [data, authorScope])

  const maxAuthorValue = useMemo(() => {
    if (authorsList.length === 0) return 1
    return Math.max(
      1,
      ...authorsList.map((a) =>
        authorScope === 'likes'
          ? a.likedCount
          : authorScope === 'collections'
            ? a.collectedCount
            : a.totalUniqueCount
      )
    )
  }, [authorsList, authorScope])

  const activeCategories = useMemo(() => {
    if (!data) return { list: [] as CategoryStatItem[], total: 0 }
    if (categoryScope === 'likes') {
      return { list: data.categoriesByLikes, total: data.totals.likedCount }
    }
    if (categoryScope === 'collections') {
      return { list: data.categoriesByCollections, total: data.totals.collectedCount }
    }
    return { list: data.categoriesCombined, total: data.totals.uniqueWorksCount }
  }, [data, categoryScope])

  if (!props.hasAccount) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
        <div className="w-14 h-14 rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center mb-4">
          <BarChart3 className="w-7 h-7" />
        </div>
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          连接抖音账号后即可查看数据统计
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          这里将展示你最常点赞的博主排行、每年点赞与收藏趋势、以及你发布作品的全面数据图表看板。
        </p>
      </div>
    )
  }

  const isPublishedTab = props.activeTab === 'published'
  const pubTotals = props.publishedAnalytics?.totals
  const pubSpanText =
    pubTotals?.earliestYear && pubTotals?.latestYear
      ? pubTotals.earliestYear === pubTotals.latestYear
        ? `${pubTotals.earliestYear} 年`
        : `${pubTotals.earliestYear} — ${pubTotals.latestYear}`
      : '暂无年份'

  const topCreator = data?.topAuthorsByLikes[0] ?? data?.topAuthorsCombined[0] ?? null
  const yearSpanText =
    data?.totals.earliestYear && data?.totals.latestYear
      ? data.totals.earliestYear === data.totals.latestYear
        ? `${data.totals.earliestYear} 年`
        : `${data.totals.earliestYear} — ${data.totals.latestYear}`
      : '暂无年份'

  const srcStats = data?.categorySourceStats
  const officialTagPct =
    srcStats && srcStats.totalCount > 0
      ? Math.round((srcStats.videoTagCount / srcStats.totalCount) * 100)
      : 0
  const inferredTagPct =
    srcStats && srcStats.totalCount > 0
      ? Math.round((srcStats.inferredCount / srcStats.totalCount) * 100)
      : 0

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Header Bar */}
      <header className="shrink-0 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md">
        <div className="h-12 px-5 flex items-center justify-between gap-3 app-drag">
          <div className="flex items-center gap-3 min-w-0 app-no-drag">
            <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex items-center text-xs shrink-0">
              <button
                type="button"
                onClick={() => props.onChangeTab('library')}
                className={`px-2.5 py-1 rounded-md transition ${
                  !isPublishedTab
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                点赞与收藏
              </button>
              <button
                type="button"
                onClick={() => props.onChangeTab('published')}
                className={`px-2.5 py-1 rounded-md transition ${
                  isPublishedTab
                    ? 'bg-white dark:bg-zinc-800 text-violet-600 dark:text-violet-300 font-semibold shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                我的发布数据
              </button>
            </div>

            {isPublishedTab ? (
              pubTotals && pubTotals.postsCount > 0 && (
                <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                  {pubSpanText} · 共 {formatCount(pubTotals.postsCount)} 条已发布作品
                </span>
              )
            ) : (
              data &&
              data.totals.uniqueWorksCount > 0 && (
                <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
                  {yearSpanText} · 共 {formatCount(data.totals.uniqueWorksCount)} 条去重作品
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-2 app-no-drag">
            {!isPublishedTab && (
              <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 flex items-center text-xs">
                <button
                  type="button"
                  onClick={() => props.onChangeDimension('liked')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                    props.dimension === 'liked'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  <span>按点赞/收藏年份</span>
                </button>
                <button
                  type="button"
                  onClick={() => props.onChangeDimension('published')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                    props.dimension === 'published'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                  }`}
                >
                  <Calendar className="w-3 h-3" />
                  <span>按发布年份</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={isPublishedTab ? props.onRefreshPublished : props.onRefresh}
              disabled={isPublishedTab ? props.publishedLoading : props.loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 disabled:opacity-50 transition"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  (isPublishedTab ? props.publishedLoading : props.loading) ? 'animate-spin' : ''
                }`}
              />
              <span>刷新</span>
            </button>
          </div>
        </div>
      </header>

      {isPublishedTab ? (
        <PublishedStatsPanel
          data={props.publishedAnalytics}
          loading={props.publishedLoading}
          onPlayPost={props.onPlayPublishedPost}
          onDrillDownPeriod={props.onDrillDownPublishedPeriod}
          onDrillDownCategory={props.onDrillDownPublishedCategory}
          onStartSyncPosts={props.onStartSyncPosts}
          onGoToPosts={() => props.onGoToSync('posts')}
        />
      ) : !data || data.totals.uniqueWorksCount === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center mb-4">
            <BarChart3 className="w-7 h-7" />
          </div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            同步点赞或收藏后即可生成统计图
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
            这里将展示你最常点赞的博主排行、每年点赞与收藏总数趋势折线图，以及你偏好的视频内容类型比例分布。
          </p>
          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => props.onGoToSync('likes')}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-500 text-white hover:bg-rose-600 transition"
            >
              前往同步点赞
            </button>
            <button
              type="button"
              onClick={() => props.onGoToSync('collections')}
              className="px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition"
            >
              前往同步收藏夹
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-5 py-5 pb-16 space-y-5">
        {data && (
          <>
            {/* KPI Summary Row */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <span>累计点赞</span>
                  <Heart className="w-4 h-4 text-rose-500" />
                </div>
                <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatCount(data.totals.likedCount)}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  视频 {formatCount(data.totals.videoCount)} · 图集{' '}
                  {formatCount(data.totals.galleryCount)}
                </div>
              </div>

              <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <span>累计收藏</span>
                  <Bookmark className="w-4 h-4 text-amber-500" />
                </div>
                <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatCount(data.totals.collectedCount)}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {data.totals.collectionFoldersCount > 0
                    ? `含 ${formatCount(data.totals.collectionFoldersCount)} 个自定义收藏夹`
                    : data.totals.collectedCount === 0
                      ? '前往「我的收藏夹」即可同步'
                      : '已归档全部收藏视频'}
                </div>
              </div>

              <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <span>涉及博主总数</span>
                  <Users className="w-4 h-4 text-sky-500" />
                </div>
                <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatCount(data.totals.uniqueAuthorsCount)}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 truncate tabular-nums">
                  {topCreator
                    ? `最爱：@${topCreator.authorName} (${formatCount(topCreator.likedCount || topCreator.totalUniqueCount)})`
                    : '暂无博主数据'}
                </div>
              </div>

              <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                  <span>时间跨度</span>
                  <TrendingUp className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {yearSpanText}
                </div>
                <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  共 {data.yearlyTrends.length} 个年度 · {formatCount(data.totals.liveCount)} 条实况
                </div>
              </div>
            </section>

            {/* Chart 1: Yearly Likes & Collections Line Chart */}
            <section className="rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-rose-500" />
                    <span>每年点赞 / 收藏视频总数趋势</span>
                  </h2>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {props.dimension === 'liked'
                      ? '基于抖音分页游标估算互动年份（无游标时间戳的收藏记录自动按作品发布年份兜底）；点击任意年份可跳转查看'
                      : '按作品原始发布年份精确统计；点击任意年份可跳转查看该年作品'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-300">
                    {(trendMode === 'both' || trendMode === 'likes') && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-0.5 bg-rose-500 rounded-full" />
                        <span className="w-2 h-2 rounded-full bg-rose-500 -ml-2" />
                        <span>点赞</span>
                      </span>
                    )}
                    {(trendMode === 'both' || trendMode === 'collections') && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 border-t-2 border-dashed border-amber-500" />
                        <span className="w-2 h-2 rotate-45 border border-amber-500 bg-white dark:bg-zinc-950 -ml-2" />
                        <span>收藏</span>
                      </span>
                    )}
                  </div>

                  <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
                    {(
                      [
                        ['both', '全部对比'],
                        ['likes', '仅点赞'],
                        ['collections', '仅收藏']
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setTrendMode(value)}
                        className={`px-2 py-1 rounded-md transition ${
                          trendMode === value
                            ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <YearlyLineChart
                points={data.yearlyTrends}
                mode={trendMode}
                onSelectYear={props.onDrillDownYear}
              />
            </section>

            {/* Bottom Two Charts: Top Authors + Category Proportion */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Chart 2: Likes/Collections per Creator (List or Vertical Column Bar Chart) */}
              <section className="lg:col-span-7 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-rose-500" />
                      <span>博主视频数量排行</span>
                    </h2>
                    <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                      点击任意博主可直接筛选查看该博主的全部作品
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* List vs Vertical Bar Chart toggle */}
                    <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAuthorChartType('list')}
                        title="切换为排行列表"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition ${
                          authorChartType === 'list'
                            ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        <List className="w-3 h-3" />
                        <span>排行</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthorChartType('bar')}
                        title="切换为竖向柱状图"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition ${
                          authorChartType === 'bar'
                            ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                            : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                        }`}
                      >
                        <BarChart2 className="w-3 h-3" />
                        <span>柱状图</span>
                      </button>
                    </div>

                    {/* Scope toggle */}
                    <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
                      {(
                        [
                          ['likes', '点赞'],
                          ['collections', '收藏'],
                          ['combined', '合计']
                        ] as const
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setAuthorScope(val)}
                          className={`px-2 py-1 rounded-md transition ${
                            authorScope === val
                              ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                              : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <select
                      value={authorLimit}
                      onChange={(e) => setAuthorLimit(Number(e.target.value) as 15 | 30 | 50)}
                      aria-label="显示博主数量"
                      className="px-2 py-1 rounded-lg text-[11px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
                    >
                      <option value={15}>Top 15</option>
                      <option value={30}>Top 30</option>
                      <option value={50}>Top 50</option>
                    </select>
                  </div>
                </div>

                {authorsList.length === 0 ? (
                  <div className="py-12 text-center text-xs text-zinc-400">
                    {authorScope === 'collections'
                      ? '尚未同步收藏夹内容，暂无收藏博主排行'
                      : '暂无博主统计数据'}
                  </div>
                ) : authorChartType === 'bar' ? (
                  <AuthorsColumnChart
                    authors={authorsList}
                    scope={authorScope}
                    denominator={authorDenominator}
                    onSelectAuthor={props.onDrillDownAuthor}
                  />
                ) : (
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {authorsList.map((author, idx) => {
                      const val =
                        authorScope === 'likes'
                          ? author.likedCount
                          : authorScope === 'collections'
                            ? author.collectedCount
                            : author.totalUniqueCount
                      const barPct = Math.max(3, Math.round((val / maxAuthorValue) * 100))
                      const sharePct = (val / authorDenominator) * 100
                      const drillScope: LibraryScope =
                        authorScope === 'collections' ||
                        (authorScope === 'combined' &&
                          author.likedCount === 0 &&
                          author.collectedCount > 0)
                          ? 'collections'
                          : 'likes'

                      return (
                        <button
                          key={`${author.authorName}-${idx}`}
                          type="button"
                          onClick={() => props.onDrillDownAuthor(author.authorName, drillScope)}
                          className="w-full group flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition text-left"
                        >
                          <span
                            className={`w-6 text-right text-[11px] font-semibold tabular-nums shrink-0 ${
                              idx === 0
                                ? 'text-rose-500'
                                : idx === 1
                                  ? 'text-amber-500'
                                  : idx === 2
                                    ? 'text-sky-500'
                                    : 'text-zinc-400'
                            }`}
                          >
                            {idx + 1}
                          </span>

                          {author.authorAvatarUrl ? (
                            <img
                              src={author.authorAvatarUrl}
                              alt={author.authorName}
                              loading="lazy"
                              className="w-6 h-6 rounded-full object-cover shrink-0 bg-zinc-200 dark:bg-zinc-800"
                            />
                          ) : (
                            <div className="w-6 h-6 rounded-full shrink-0 bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center text-[10px] font-semibold">
                              {author.authorName.slice(0, 1)}
                            </div>
                          )}

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-zinc-800 dark:text-zinc-100 truncate group-hover:text-rose-600 dark:group-hover:text-rose-400 transition">
                                @{author.authorName}
                              </span>
                              <span className="shrink-0 flex items-center gap-2.5 tabular-nums text-[11px]">
                                <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-right min-w-[56px]">
                                  {formatCount(val)} 条
                                </span>
                                <span className="text-zinc-400 text-right w-11">
                                  {formatPct(sharePct)}
                                </span>
                              </span>
                            </div>

                            <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                              {authorScope === 'combined' &&
                              author.likedCount > 0 &&
                              author.collectedCount > 0 ? (
                                <div
                                  className="h-full flex rounded-full overflow-hidden"
                                  style={{ width: `${barPct}%` }}
                                >
                                  <div
                                    className="h-full bg-rose-500"
                                    style={{
                                      width: `${Math.round(
                                        (author.likedCount /
                                          (author.likedCount + author.collectedCount)) *
                                          100
                                      )}%`
                                    }}
                                  />
                                  <div className="h-full flex-1 bg-amber-500" />
                                </div>
                              ) : (
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    authorScope === 'collections' ? 'bg-amber-500' : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              )}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Chart 3: Video Content Category / Media Type Proportion */}
              <section className="lg:col-span-5 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                        <PieChart className="w-4 h-4 text-rose-500" />
                        <span>视频类型比例</span>
                      </h2>
                      <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {categoryTab === 'topic'
                          ? '点击分类可筛选对应主题视频'
                          : '按视频时长与图集形态统计偏好'}
                      </p>
                    </div>

                    <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
                      <button
                        type="button"
                        onClick={() => setCategoryTab('topic')}
                        className={`px-2 py-1 rounded-md transition ${
                          categoryTab === 'topic'
                            ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        内容分类
                      </button>
                      <button
                        type="button"
                        onClick={() => setCategoryTab('media')}
                        className={`px-2 py-1 rounded-md transition ${
                          categoryTab === 'media'
                            ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        时长形态
                      </button>
                    </div>
                  </div>

                  {categoryTab === 'topic' ? (
                    <>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        {(
                          [
                            ['combined', '全部作品'],
                            ['likes', '仅点赞'],
                            ['collections', '仅收藏']
                          ] as const
                        ).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setCategoryScope(val)}
                            className={`px-2.5 py-0.5 rounded-full border transition ${
                              categoryScope === val
                                ? 'bg-rose-500/12 border-rose-500/40 text-rose-600 dark:text-rose-400 font-medium'
                                : 'border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <CategoryDonut
                        items={activeCategories.list}
                        totalCount={activeCategories.total}
                        onSelectCategory={(cat) => {
                          const targetScope: LibraryScope =
                            categoryScope === 'collections' ||
                            (categoryScope === 'combined' &&
                              data.totals.likedCount === 0 &&
                              data.totals.collectedCount > 0)
                              ? 'collections'
                              : 'likes'
                          props.onDrillDownCategory(cat, targetScope)
                        }}
                      />
                    </>
                  ) : (
                    <div className="space-y-4 pt-1">
                      <div className="h-4 w-full rounded-full overflow-hidden flex bg-zinc-100 dark:bg-zinc-800">
                        {data.durationBreakdown.map((b, i) => (
                          <div
                            key={b.key}
                            style={{
                              width: `${Math.max(2, b.percentage)}%`,
                              backgroundColor: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length]
                            }}
                            title={`${b.label}：${formatCount(b.count)} 条 (${formatPct(b.percentage)})`}
                          />
                        ))}
                      </div>

                      <div className="space-y-2">
                        {data.durationBreakdown.map((b, i) => (
                          <div
                            key={b.key}
                            className="flex items-center justify-between gap-3 px-1 text-xs"
                          >
                            <span className="flex items-center gap-2.5 text-zinc-700 dark:text-zinc-200 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{
                                  backgroundColor: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length]
                                }}
                              />
                              <span className="truncate">{b.label}</span>
                            </span>
                            <span className="shrink-0 flex items-center gap-3 tabular-nums">
                              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 text-right min-w-[66px]">
                                {formatCount(b.count)} 条
                              </span>
                              <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-right w-12">
                                {formatPct(b.percentage)}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        <Film className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          视频 {formatCount(data.totals.videoCount)} 条 · 图集{' '}
                          {formatCount(data.totals.galleryCount)} 条 · 实况照片{' '}
                          {formatCount(data.totals.liveCount)} 条
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Data Provenance Caveat */}
                {categoryTab === 'topic' && srcStats && srcStats.totalCount > 0 && (
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-start gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed tabular-nums">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-400" />
                    <span>
                      分类依据：抖音官方标签 {officialTagPct}% · 标题与话题智能识别 {inferredTagPct}%
                      {srcStats.videoTagCount === 0
                        ? '（旧版归档未含官方标签，后续同步将自动补充抖音 video_tag 分类）'
                        : ''}
                    </span>
                  </div>
                )}
              </section>
            </div>
          </>
        )}
        </div>
      )}
    </div>
  )
}
