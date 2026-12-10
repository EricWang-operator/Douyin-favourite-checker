import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Award,
  BarChart3,
  Bookmark,
  Clock,
  Eye,
  Film,
  Flame,
  Grid,
  Heart,
  Info,
  Layers,
  MessageCircle,
  PieChart,
  Play,
  Share2,
  Sparkles,
  TrendingUp
} from 'lucide-react'
import type {
  PublishedAnalyticsSummary,
  PublishedCategoryPerfItem,
  PublishedDiggTierItem,
  PublishedDurationPerfItem,
  PublishedEngagementMixItem,
  PublishedHeatmapCell,
  PublishedPeriodPoint,
  PublishedPostPoint
} from '../../../shared/contracts'
import { formatCompactNumber, formatDuration, formatYearMonthDate } from '../utils/format'

interface PublishedStatsPanelProps {
  data: PublishedAnalyticsSummary | null
  loading: boolean
  onPlayPost: (awemeId: string) => void
  onDrillDownPeriod: (year: number, month: number | null) => void
  onDrillDownCategory: (category: string) => void
  onStartSyncPosts: () => void
  onGoToPosts: () => void
}

type TrendMetricKey = 'engagement' | 'digg' | 'comment' | 'collect' | 'share' | 'play'
type PostSortKey = 'engagement' | 'digg' | 'comment' | 'collect' | 'share' | 'play'

const MIX_COLORS: Record<PublishedEngagementMixItem['key'], string> = {
  digg: '#f43f5e',
  collect: '#f59e0b',
  comment: '#0ea5e9',
  share: '#10b981'
}

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const SLOT_LABELS = ['00–06点', '06–09点', '09–12点', '12–18点', '18–22点', '22–24点']

function niceAxisMax(maxVal: number): number {
  if (maxVal <= 4) return Math.max(4, Math.ceil(maxVal))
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
  return Math.round(n).toLocaleString()
}

function formatPct(n: number): string {
  return `${n.toFixed(1)}%`
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return text.slice(0, maxChars - 1) + '…'
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/* -------------------------------------------------------------------------- */
/* Chart 1: Combo Bar (Post Frequency) + Line (Engagement Trend)              */
/* -------------------------------------------------------------------------- */
function ComboTrendChart(props: {
  monthlyTrends: PublishedPeriodPoint[]
  yearlyTrends: PublishedPeriodPoint[]
  hasPlayCount: boolean
  onSelectPeriod: (year: number, month: number | null) => void
}) {
  const [granularity, setGranularity] = useState<'monthly' | 'yearly'>(() =>
    props.monthlyTrends.length <= 1 ? 'yearly' : 'monthly'
  )
  const [metric, setMetric] = useState<TrendMetricKey>('engagement')
  const [valueMode, setValueMode] = useState<'total' | 'avg'>('total')
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [viewportW, setViewportW] = useState(640)

  const points = granularity === 'monthly' ? props.monthlyTrends : props.yearlyTrends

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => setViewportW(Math.max(320, el.clientWidth))
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  const metricLabelMap: Record<TrendMetricKey, string> = {
    engagement: '综合互动',
    digg: '获赞',
    comment: '评论',
    collect: '收藏',
    share: '分享',
    play: '播放量'
  }

  const getLineValue = (p: PublishedPeriodPoint): number => {
    const raw =
      metric === 'engagement'
        ? p.engagementCount
        : metric === 'digg'
          ? p.diggCount
          : metric === 'comment'
            ? p.commentCount
            : metric === 'collect'
              ? p.collectCount
              : metric === 'share'
                ? p.shareCount
                : p.playCount
    if (valueMode === 'avg') {
      return p.postsCount > 0 ? raw / p.postsCount : 0
    }
    return raw
  }

  const maxPosts = Math.max(1, ...points.map((p) => p.postsCount))
  const leftYMax = niceAxisMax(maxPosts)
  const maxLineVal = Math.max(1, ...points.map(getLineValue))
  const rightYMax = niceAxisMax(maxLineVal)

  const height = 264
  const pad = { top: 24, bottom: 38, right: 12 }
  const leftAxisW = 42
  const rightAxisW = 54
  const plotH = height - pad.top - pad.bottom
  const innerViewportW = Math.max(220, viewportW - leftAxisW - rightAxisW)
  const minStep = granularity === 'monthly' ? 42 : 70
  const plotW = Math.max(innerViewportW, points.length * minStep)
  const step = plotW / Math.max(1, points.length)
  const barW = Math.min(28, Math.max(10, Math.floor(step * 0.44)))

  const xAt = (i: number) => step * (i + 0.5)
  const yLeftAt = (v: number) => pad.top + plotH - (v / leftYMax) * plotH
  const yRightAt = (v: number) => pad.top + plotH - (v / rightYMax) * plotH

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yRightAt(getLineValue(p)).toFixed(1)}`)
    .join(' ')

  const areaPath =
    points.length > 1
      ? `${linePath} L ${xAt(points.length - 1).toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
      : ''

  const leftTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(leftYMax * t))
  const rightTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(rightYMax * t))
  const hovered = hoveredIdx !== null ? points[hoveredIdx] ?? null : null
  const labelStride = granularity === 'monthly' && points.length > 16 ? Math.ceil(points.length / 12) : 1

  return (
    <section className="rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-violet-500" />
            <span>发布频率与互动趋势</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            柱状图表示发布篇数（左轴），折线图表示{valueMode === 'avg' ? '篇均' : '周期累计'}
            {metricLabelMap[metric]}（右轴）；点击任意时段可下钻作品
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
            {(
              [
                ['monthly', '按月'],
                ['yearly', '按年']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setHoveredIdx(null)
                  setGranularity(val)
                }}
                className={`px-2 py-1 rounded-md transition ${
                  granularity === val
                    ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
            {(
              [
                ['total', '周期总量'],
                ['avg', '篇均表现']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setValueMode(val)}
                className={`px-2 py-1 rounded-md transition ${
                  valueMode === val
                    ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as TrendMetricKey)}
            aria-label="趋势指标"
            className="px-2 py-1 rounded-lg text-[11px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
          >
            <option value="engagement">综合互动</option>
            <option value="digg">获赞数</option>
            <option value="comment">评论数</option>
            <option value="collect">收藏数</option>
            <option value="share">分享数</option>
            {props.hasPlayCount && <option value="play">播放量</option>}
          </select>
        </div>
      </div>

      {/* Legend & Hover Readout */}
      <div className="min-h-[28px] px-3 py-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-4 text-zinc-600 dark:text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-violet-500/75" />
            <span>发布篇数</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-rose-500 rounded-full" />
            <span>
              {valueMode === 'avg' ? '篇均' : ''}
              {metricLabelMap[metric]}
            </span>
          </span>
        </div>

        {hovered ? (
          <div className="flex flex-wrap items-center gap-3 tabular-nums text-zinc-700 dark:text-zinc-200">
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{hovered.label}</span>
            <span className="text-violet-600 dark:text-violet-400">
              发布 {hovered.postsCount} 篇
            </span>
            <span className="text-rose-600 dark:text-rose-400 font-medium">
              {valueMode === 'avg' ? '篇均' : ''}
              {metricLabelMap[metric]} {formatCompactNumber(Math.round(getLineValue(hovered)))}
            </span>
            <span className="text-zinc-400">
              赞 {formatCompactNumber(hovered.diggCount)} · 藏 {formatCompactNumber(hovered.collectCount)} · 评{' '}
              {formatCompactNumber(hovered.commentCount)} · 转 {formatCompactNumber(hovered.shareCount)}
            </span>
          </div>
        ) : (
          <span className="text-zinc-400">
            悬停柱子或节点查看详细数据{plotW > innerViewportW ? ' · 支持左右滚动' : ''}
          </span>
        )}
      </div>

      {points.length === 0 ? (
        <div className="h-52 flex items-center justify-center text-xs text-zinc-400">
          暂无有效发布时间记录
        </div>
      ) : (
        <div ref={wrapRef} className="w-full flex items-start select-none">
          {/* Left Y-axis (Post Count) */}
          <svg width={leftAxisW} height={height} aria-hidden="true" className="shrink-0 overflow-visible">
            {leftTicks.map((tick, idx) => (
              <text
                key={`l-${idx}`}
                x={leftAxisW - 6}
                y={yLeftAt(tick) + 3.5}
                textAnchor="end"
                className="fill-violet-500/80 dark:fill-violet-400/80 text-[10px] tabular-nums"
              >
                {tick}
              </text>
            ))}
          </svg>

          {/* Scrollable Plot Area */}
          <div className="flex-1 min-w-0 overflow-x-auto pb-1">
            <svg
              width={plotW}
              height={height}
              role="img"
              aria-label="发布频率与互动趋势组合图"
              className="block"
            >
              <defs>
                <linearGradient id="dfc-post-line-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {leftTicks.map((tick, idx) => {
                const y = yLeftAt(tick)
                return (
                  <line
                    key={`g-${idx}`}
                    x1={0}
                    x2={plotW - pad.right}
                    y1={y}
                    y2={y}
                    className="stroke-zinc-200/80 dark:stroke-zinc-800"
                    strokeDasharray={idx === 0 ? undefined : '3 3'}
                    strokeWidth={1}
                  />
                )
              })}

              {/* Post count bars */}
              {points.map((p, i) => {
                const cx = xAt(i)
                const h = p.postsCount > 0 ? Math.max(3, (p.postsCount / leftYMax) * plotH) : 0
                const by = pad.top + plotH - h
                const isHovered = hoveredIdx === i
                return (
                  <g key={`b-${p.key}`}>
                    {isHovered && (
                      <rect
                        x={cx - step / 2 + 1}
                        y={pad.top - 10}
                        width={Math.max(16, step - 2)}
                        height={plotH + 14}
                        rx={6}
                        className="fill-zinc-100/85 dark:fill-zinc-800/45"
                      />
                    )}
                    {h > 0 && (
                      <rect
                        x={cx - barW / 2}
                        y={by}
                        width={barW}
                        height={h}
                        rx={4}
                        fill="#8b5cf6"
                        opacity={hoveredIdx !== null && !isHovered ? 0.35 : 0.72}
                        className="transition-opacity"
                      />
                    )}
                  </g>
                )
              })}

              {/* Line area & line */}
              {areaPath && <path d={areaPath} fill="url(#dfc-post-line-grad)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="#f43f5e"
                  strokeWidth={2.25}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Nodes, X labels, and hit targets */}
              {points.map((p, i) => {
                const cx = xAt(i)
                const val = getLineValue(p)
                const cy = yRightAt(val)
                const isHovered = hoveredIdx === i
                const showLabel = i % labelStride === 0 || isHovered || i === points.length - 1
                return (
                  <g
                    key={`n-${p.key}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    onClick={() => props.onSelectPeriod(p.year, p.month ?? null)}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 5 : 3.2}
                      fill="#f43f5e"
                      className="stroke-white dark:stroke-zinc-950"
                      strokeWidth={1.75}
                    />
                    {showLabel && (
                      <text
                        x={cx}
                        y={height - 12}
                        textAnchor="middle"
                        className={`text-[10px] tabular-nums ${
                          isHovered
                            ? 'fill-zinc-900 dark:fill-zinc-100 font-semibold'
                            : 'fill-zinc-500 dark:fill-zinc-400'
                        }`}
                      >
                        {p.label}
                      </text>
                    )}
                    <rect
                      x={cx - step / 2}
                      y={pad.top - 10}
                      width={step}
                      height={plotH + pad.bottom}
                      fill="transparent"
                    >
                      <title>
                        {p.label} · 发布 {p.postsCount} 篇 · {metricLabelMap[metric]}{' '}
                        {formatCompactNumber(Math.round(val))}
                      </title>
                    </rect>
                  </g>
                )
              })}
            </svg>
          </div>

          {/* Right Y-axis (Engagement Metric) */}
          <svg width={rightAxisW} height={height} aria-hidden="true" className="shrink-0 overflow-visible">
            {rightTicks.map((tick, idx) => (
              <text
                key={`r-${idx}`}
                x={8}
                y={yRightAt(tick) + 3.5}
                textAnchor="start"
                className="fill-rose-500/85 dark:fill-rose-400/85 text-[10px] tabular-nums"
              >
                {formatAxisNumber(tick)}
              </text>
            ))}
          </svg>
        </div>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart 2: Top Performing Posts Horizontal Stacked / Single Bar Chart        */
/* -------------------------------------------------------------------------- */
function PostPerformanceBarChart(props: {
  posts: PublishedPostPoint[]
  hasPlayCount: boolean
  onPlayPost: (awemeId: string) => void
}) {
  const [sortBy, setSortBy] = useState<PostSortKey>('engagement')
  const [barMode, setBarMode] = useState<'stacked' | 'single'>('stacked')
  const [limit, setLimit] = useState<10 | 20>(10)

  const getMetricValue = (p: PublishedPostPoint, key: PostSortKey): number => {
    switch (key) {
      case 'digg':
        return p.diggCount
      case 'comment':
        return p.commentCount
      case 'collect':
        return p.collectCount
      case 'share':
        return p.shareCount
      case 'play':
        return p.playCount
      case 'engagement':
      default:
        return p.engagementCount
    }
  }

  const ranked = useMemo(() => {
    return [...props.posts]
      .sort((a, b) => getMetricValue(b, sortBy) - getMetricValue(a, sortBy) || b.publishedAt - a.publishedAt)
      .slice(0, limit)
  }, [props.posts, sortBy, limit])

  const activeKey: PostSortKey = barMode === 'stacked' ? 'engagement' : sortBy
  const maxVal = Math.max(1, ...ranked.map((p) => getMetricValue(p, activeKey)))

  const singleBarColor =
    sortBy === 'digg'
      ? 'bg-rose-500'
      : sortBy === 'collect'
        ? 'bg-amber-500'
        : sortBy === 'comment'
          ? 'bg-sky-500'
          : sortBy === 'share'
            ? 'bg-emerald-500'
            : 'bg-violet-500'

  return (
    <section className="lg:col-span-7 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Award className="w-4 h-4 text-rose-500" />
            <span>单条作品表现排行</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            堆叠条直观拆解赞/藏/评/转贡献，点击任意作品可立即播放详情
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
            <button
              type="button"
              onClick={() => setBarMode('stacked')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition ${
                barMode === 'stacked'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>互动构成</span>
            </button>
            <button
              type="button"
              onClick={() => setBarMode('single')}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md transition ${
                barMode === 'single'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <BarChart3 className="w-3 h-3" />
              <span>单项指标</span>
            </button>
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as PostSortKey)}
            aria-label="排行排序指标"
            className="px-2 py-1 rounded-lg text-[11px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
          >
            <option value="engagement">综合互动</option>
            <option value="digg">获赞数</option>
            <option value="collect">收藏数</option>
            <option value="comment">评论数</option>
            <option value="share">分享数</option>
            {props.hasPlayCount && <option value="play">播放量</option>}
          </select>

          <select
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value) as 10 | 20)}
            aria-label="排行数量"
            className="px-2 py-1 rounded-lg text-[11px] bg-zinc-100 dark:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
          >
            <option value={10}>Top 10</option>
            <option value={20}>Top 20</option>
          </select>
        </div>
      </div>

      {barMode === 'stacked' && (
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> 点赞
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-500" /> 收藏
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-sky-500" /> 评论
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> 分享
          </span>
        </div>
      )}

      <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
        {ranked.map((post, idx) => {
          const val = getMetricValue(post, activeKey)
          const totalBarPct = val > 0 ? Math.max(3, Math.round((val / maxVal) * 100)) : 0
          const engSum = Math.max(1, post.engagementCount)
          const diggPct = (post.diggCount / engSum) * 100
          const collectPct = (post.collectCount / engSum) * 100
          const commentPct = (post.commentCount / engSum) * 100
          const sharePct = Math.max(0, 100 - diggPct - collectPct - commentPct)

          return (
            <button
              key={post.awemeId}
              type="button"
              onClick={() => props.onPlayPost(post.awemeId)}
              className="w-full group flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition text-left"
              title={`${post.title || '无标题作品'} · 赞 ${post.diggCount} / 藏 ${post.collectCount} / 评 ${post.commentCount} / 转 ${post.shareCount}`}
            >
              <span
                className={`w-5 text-right text-[11px] font-semibold tabular-nums shrink-0 ${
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

              {post.localCoverUrl || post.coverUrl ? (
                <img
                  src={post.localCoverUrl || post.coverUrl || undefined}
                  alt={post.title || '作品封面'}
                  loading="lazy"
                  className="w-7 h-9 rounded-md object-cover shrink-0 bg-zinc-200 dark:bg-zinc-800"
                />
              ) : (
                <div className="w-7 h-9 rounded-md shrink-0 bg-zinc-200/80 dark:bg-zinc-800 flex items-center justify-center text-zinc-400">
                  <Film className="w-3.5 h-3.5" />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-800 dark:text-zinc-100 truncate group-hover:text-violet-600 dark:group-hover:text-violet-400 transition">
                    {post.title || '无标题作品'}
                  </span>
                  <span className="shrink-0 flex items-center gap-2 tabular-nums text-[11px]">
                    <span className="text-[10px] text-zinc-400 hidden sm:inline">
                      {formatYearMonthDate(post.publishedAt)}
                    </span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 min-w-[48px] text-right">
                      {formatCompactNumber(val)}
                    </span>
                  </span>
                </div>

                <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  {barMode === 'stacked' ? (
                    <div
                      className="h-full flex rounded-full overflow-hidden"
                      style={{ width: `${totalBarPct}%` }}
                    >
                      {post.diggCount > 0 && (
                        <div className="h-full bg-rose-500" style={{ width: `${diggPct}%` }} />
                      )}
                      {post.collectCount > 0 && (
                        <div className="h-full bg-amber-500" style={{ width: `${collectPct}%` }} />
                      )}
                      {post.commentCount > 0 && (
                        <div className="h-full bg-sky-500" style={{ width: `${commentPct}%` }} />
                      )}
                      {post.shareCount > 0 && (
                        <div className="h-full bg-emerald-500" style={{ width: `${sharePct}%` }} />
                      )}
                    </div>
                  ) : (
                    <div
                      className={`h-full rounded-full transition-all ${singleBarColor}`}
                      style={{ width: `${totalBarPct}%` }}
                    />
                  )}
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart 3: Engagement Mix Donut + Conversion Ratios                          */
/* -------------------------------------------------------------------------- */
function EngagementMixDonut(props: {
  mix: PublishedEngagementMixItem[]
  totalEngagement: number
  collectToLikeRate: number
  commentToLikeRate: number
  shareToLikeRate: number
  engagementPerPlayRate: number | null
}) {
  const [hoveredKey, setHoveredKey] = useState<PublishedEngagementMixItem['key'] | null>(null)
  const nonZero = props.mix.filter((m) => m.count > 0)
  const active =
    (hoveredKey ? props.mix.find((m) => m.key === hoveredKey) : null) ??
    nonZero[0] ??
    props.mix[0]!

  const size = 168
  const strokeWidth = 22
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius

  let offsetAcc = 0
  const arcs = nonZero.map((item) => {
    const ratio = props.totalEngagement > 0 ? item.count / props.totalEngagement : 0
    const segLen = Math.max(2, ratio * circumference)
    const dashOffset = -offsetAcc
    offsetAcc += ratio * circumference
    return {
      item,
      color: MIX_COLORS[item.key],
      dashArray: `${Math.max(1, segLen - 1.5)} ${circumference}`,
      dashOffset
    }
  })

  const ratios = [
    {
      label: '收藏 / 点赞比（干货沉淀度）',
      value: props.collectToLikeRate,
      color: 'bg-amber-500'
    },
    {
      label: '评论 / 点赞比（讨论互动度）',
      value: props.commentToLikeRate,
      color: 'bg-sky-500'
    },
    {
      label: '分享 / 点赞比（传播裂变度）',
      value: props.shareToLikeRate,
      color: 'bg-emerald-500'
    }
  ]

  return (
    <section className="lg:col-span-5 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between gap-4">
      <div>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
          <PieChart className="w-4 h-4 text-amber-500" />
          <span>互动结构与转化率</span>
        </h2>
        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
          四维互动占比构成及深度互动转化效率
        </p>
      </div>

      {props.totalEngagement === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-zinc-400">
          暂无互动数据
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4">
          <div className="relative shrink-0" style={{ width: size, height: size }}>
            <svg
              width={size}
              height={size}
              viewBox={`0 0 ${size} ${size}`}
              role="img"
              aria-label="作品互动结构占比环形图"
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
                const isHovered = hoveredKey === item.key
                const isDimmed = hoveredKey !== null && !isHovered
                return (
                  <circle
                    key={item.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={color}
                    strokeWidth={isHovered ? strokeWidth + 4 : strokeWidth}
                    strokeDasharray={dashArray}
                    strokeDashoffset={dashOffset}
                    opacity={isDimmed ? 0.35 : 1}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredKey(item.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  >
                    <title>
                      {item.label}：{item.count.toLocaleString()}（{formatPct(item.percentage)}）
                    </title>
                  </circle>
                )
              })}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
              <div className="text-lg font-bold text-zinc-900 dark:text-zinc-100 tabular-nums leading-tight">
                {formatPct(active.percentage)}
              </div>
              <div className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 mt-0.5">
                {active.label}
              </div>
              <div className="text-[10px] text-zinc-400 tabular-nums">
                {formatCompactNumber(active.count)}
              </div>
            </div>
          </div>

          <div className="w-full grid grid-cols-2 gap-1.5">
            {props.mix.map((item) => (
              <div
                key={item.key}
                onMouseEnter={() => setHoveredKey(item.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition cursor-default ${
                  hoveredKey === item.key
                    ? 'bg-zinc-100 dark:bg-zinc-800'
                    : 'bg-zinc-50/80 dark:bg-zinc-800/40'
                }`}
              >
                <span className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-200">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: MIX_COLORS[item.key] }}
                  />
                  <span>{item.label}</span>
                </span>
                <span className="tabular-nums text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatCompactNumber(item.count)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Conversion Ratio Bars */}
      <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
        {ratios.map((r) => (
          <div key={r.label} className="space-y-1 text-[11px]">
            <div className="flex items-center justify-between text-zinc-600 dark:text-zinc-300 tabular-nums">
              <span>{r.label}</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formatPct(r.value)}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${r.color}`}
                style={{ width: `${Math.min(100, Math.max(r.value > 0 ? 3 : 0, r.value))}%` }}
              />
            </div>
          </div>
        ))}
        {props.engagementPerPlayRate !== null && (
          <div className="pt-1 flex items-center justify-between text-[11px] text-zinc-600 dark:text-zinc-300 tabular-nums">
            <span>综合互动 / 播放比</span>
            <span className="font-semibold text-violet-600 dark:text-violet-400">
              {formatPct(props.engagementPerPlayRate)}
            </span>
          </div>
        )}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart 4: Duration vs Performance Scatter Plot + Bucket Bar Chart           */
/* -------------------------------------------------------------------------- */
function DurationPerformanceCard(props: {
  posts: PublishedPostPoint[]
  buckets: PublishedDurationPerfItem[]
  onPlayPost: (awemeId: string) => void
}) {
  const [viewMode, setViewMode] = useState<'scatter' | 'bucket'>('scatter')
  const [yMetric, setYMetric] = useState<'engagement' | 'digg'>('engagement')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const scatterRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(540)

  useEffect(() => {
    const el = scatterRef.current
    if (!el) return
    const update = () => setWidth(Math.max(300, el.clientWidth))
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [viewMode])

  const height = 250
  const pad = { top: 20, right: 20, bottom: 34, left: 50 }
  const innerW = Math.max(160, width - pad.left - pad.right)
  const innerH = height - pad.top - pad.bottom

  const points = useMemo(
    () =>
      props.posts.map((p) => ({
        post: p,
        xSec: p.mediaType === 'gallery' ? 0 : Math.round(p.durationMs / 1000),
        yVal: yMetric === 'engagement' ? p.engagementCount : p.diggCount,
        depth: p.commentCount + p.shareCount
      })),
    [props.posts, yMetric]
  )

  const maxSec = Math.max(30, ...points.map((p) => p.xSec))
  const xMax = niceAxisMax(maxSec)
  const maxY = Math.max(4, ...points.map((p) => p.yVal))
  const yMax = niceAxisMax(maxY)
  const maxDepth = Math.max(1, ...points.map((p) => p.depth))

  const medX = computeMedian(points.map((p) => p.xSec))
  const medY = computeMedian(points.map((p) => p.yVal))

  const xAt = (sec: number) => pad.left + (sec / xMax) * innerW
  const yAt = (v: number) => pad.top + innerH - (v / yMax) * innerH
  const hoveredPoint = hoveredId ? points.find((pt) => pt.post.awemeId === hoveredId) ?? null : null

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t))
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(xMax * t))

  const maxBucketVal = Math.max(
    1,
    ...props.buckets.map((b) => (yMetric === 'engagement' ? b.avgEngagement : b.avgDiggs))
  )

  return (
    <section className="lg:col-span-7 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-500" />
            <span>作品时长与互动表现</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            {viewMode === 'scatter'
              ? '气泡大小代表评论+分享深度，虚线为时长与互动中位数象限；点击气泡可播放'
              : '对比不同视频时长区间的篇均互动表现'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
            <button
              type="button"
              onClick={() => setViewMode('scatter')}
              className={`px-2 py-1 rounded-md transition ${
                viewMode === 'scatter'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              散点分布
            </button>
            <button
              type="button"
              onClick={() => setViewMode('bucket')}
              className={`px-2 py-1 rounded-md transition ${
                viewMode === 'bucket'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              分段均值
            </button>
          </div>

          <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
            <button
              type="button"
              onClick={() => setYMetric('engagement')}
              className={`px-2 py-1 rounded-md transition ${
                yMetric === 'engagement'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              总互动
            </button>
            <button
              type="button"
              onClick={() => setYMetric('digg')}
              className={`px-2 py-1 rounded-md transition ${
                yMetric === 'digg'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              获赞
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'scatter' ? (
        <>
          <div className="min-h-[24px] px-2.5 py-1 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 flex items-center justify-between gap-2 text-[11px]">
            {hoveredPoint ? (
              <>
                <span className="font-medium text-zinc-800 dark:text-zinc-100 truncate">
                  {hoveredPoint.post.title || '无标题作品'}
                </span>
                <span className="shrink-0 tabular-nums text-zinc-600 dark:text-zinc-300">
                  {hoveredPoint.post.mediaType === 'gallery'
                    ? '图集'
                    : formatDuration(hoveredPoint.post.durationMs) || `${hoveredPoint.xSec}s`}{' '}
                  · 赞 {formatCompactNumber(hoveredPoint.post.diggCount)} · 藏{' '}
                  {formatCompactNumber(hoveredPoint.post.collectCount)} · 评{' '}
                  {formatCompactNumber(hoveredPoint.post.commentCount)}
                </span>
              </>
            ) : (
              <div className="w-full flex items-center justify-between text-zinc-400">
                <span className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-violet-500" /> 视频
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-500" /> 图集/实况
                  </span>
                </span>
                <span>
                  中位时长 {Math.round(medX)}秒 · 中位{yMetric === 'engagement' ? '互动' : '获赞'}{' '}
                  {formatCompactNumber(Math.round(medY))}
                </span>
              </div>
            )}
          </div>

          <div ref={scatterRef} className="w-full select-none">
            <svg
              width={width}
              height={height}
              role="img"
              aria-label="作品时长与互动表现散点图"
              className="w-full overflow-visible"
            >
              {yTicks.map((tick, idx) => (
                <g key={`sy-${idx}`}>
                  <line
                    x1={pad.left}
                    x2={width - pad.right}
                    y1={yAt(tick)}
                    y2={yAt(tick)}
                    className="stroke-zinc-200/80 dark:stroke-zinc-800"
                    strokeDasharray={idx === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={pad.left - 8}
                    y={yAt(tick) + 3.5}
                    textAnchor="end"
                    className="fill-zinc-400 text-[10px] tabular-nums"
                  >
                    {formatAxisNumber(tick)}
                  </text>
                </g>
              ))}

              {xTicks.map((tick, idx) => (
                <text
                  key={`sx-${idx}`}
                  x={xAt(tick)}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-zinc-400 text-[10px] tabular-nums"
                >
                  {tick}s
                </text>
              ))}

              {/* Median quadrant reference lines */}
              <line
                x1={xAt(medX)}
                x2={xAt(medX)}
                y1={pad.top}
                y2={pad.top + innerH}
                className="stroke-zinc-300 dark:stroke-zinc-700"
                strokeDasharray="4 4"
              />
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={yAt(medY)}
                y2={yAt(medY)}
                className="stroke-zinc-300 dark:stroke-zinc-700"
                strokeDasharray="4 4"
              />

              {points.map(({ post, xSec, yVal, depth }) => {
                const cx = xAt(xSec)
                const cy = yAt(yVal)
                const r = 4.5 + Math.sqrt(depth / maxDepth) * 6.5
                const isHovered = hoveredId === post.awemeId
                const color = post.mediaType === 'gallery' ? '#f59e0b' : '#8b5cf6'
                return (
                  <circle
                    key={post.awemeId}
                    cx={cx}
                    cy={cy}
                    r={isHovered ? r + 2.5 : r}
                    fill={color}
                    fillOpacity={isHovered ? 0.95 : hoveredId ? 0.25 : 0.68}
                    stroke={isHovered ? '#fff' : color}
                    strokeWidth={isHovered ? 2 : 1}
                    className="cursor-pointer transition-all"
                    onMouseEnter={() => setHoveredId(post.awemeId)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => props.onPlayPost(post.awemeId)}
                  >
                    <title>
                      {post.title || '无标题'} ({xSec}s · {formatCompactNumber(yVal)})
                    </title>
                  </circle>
                )
              })}
            </svg>
          </div>
        </>
      ) : (
        <div className="space-y-3 pt-1">
          {props.buckets.map((b) => {
            const val = yMetric === 'engagement' ? b.avgEngagement : b.avgDiggs
            const pctWidth = Math.max(4, Math.round((val / maxBucketVal) * 100))
            return (
              <div key={b.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-800 dark:text-zinc-100">
                    {b.label}{' '}
                    <span className="text-[11px] font-normal text-zinc-400">({b.count} 篇)</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-zinc-600 dark:text-zinc-300">
                    篇均 <strong className="text-zinc-900 dark:text-zinc-100">{formatCompactNumber(Math.round(val))}</strong>
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-violet-500"
                    style={{ width: `${pctWidth}%` }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart 5: Digg Tier Distribution Histogram                                  */
/* -------------------------------------------------------------------------- */
function DiggTierHistogram(props: { tiers: PublishedDiggTierItem[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const maxCount = Math.max(1, ...props.tiers.map((t) => t.count))

  return (
    <section className="lg:col-span-5 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between gap-4">
      <div>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-rose-500" />
          <span>获赞量级分布</span>
        </h2>
        <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
          统计作品在各点赞量级区间的分布，识别爆款率与长尾分布
        </p>
      </div>

      <div className="flex-1 flex items-end gap-2.5 pt-6 pb-2 min-h-[195px]">
        {props.tiers.map((tier, idx) => {
          const barHeightPct = tier.count > 0 ? Math.max(8, Math.round((tier.count / maxCount) * 100)) : 0
          const isHovered = hoveredIdx === idx
          return (
            <div
              key={tier.key}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end select-none"
            >
              <div className="text-[10.5px] font-semibold tabular-nums text-zinc-700 dark:text-zinc-200">
                {tier.count}
              </div>
              <div className="w-full h-32 flex items-end justify-center">
                <div
                  className={`w-full max-w-[36px] rounded-t-lg transition-all ${
                    tier.count === 0
                      ? 'h-1 bg-zinc-200/70 dark:bg-zinc-800'
                      : isHovered
                        ? 'bg-rose-500 shadow-sm'
                        : idx >= 4
                          ? 'bg-gradient-to-t from-rose-500 to-amber-500'
                          : 'bg-rose-500/75'
                  }`}
                  style={tier.count > 0 ? { height: `${barHeightPct}%` } : undefined}
                  title={`${tier.label} 赞：${tier.count} 篇 (${formatPct(tier.percentage)})`}
                />
              </div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 text-center leading-tight">
                {tier.label}
              </div>
              <div className="text-[10px] tabular-nums text-zinc-400">{formatPct(tier.percentage)}</div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart 6: Posting Schedule Heatmap (7 weekdays × 6 time slots)              */
/* -------------------------------------------------------------------------- */
function PostingHeatmap(props: { cells: PublishedHeatmapCell[] }) {
  const [mode, setMode] = useState<'count' | 'avgEngagement'>('count')
  const [hoveredCell, setHoveredCell] = useState<PublishedHeatmapCell | null>(null)

  const maxVal = useMemo(() => {
    return Math.max(
      1,
      ...props.cells.map((c) => (mode === 'count' ? c.count : c.avgEngagement))
    )
  }, [props.cells, mode])

  const bestSlot = useMemo(() => {
    const active = props.cells.filter((c) => c.count > 0)
    if (active.length === 0) return null
    return [...active].sort((a, b) => b.avgEngagement - a.avgEngagement || b.count - a.count)[0]!
  }, [props.cells])

  const cellColorStyle = (cell: PublishedHeatmapCell) => {
    const val = mode === 'count' ? cell.count : cell.avgEngagement
    if (cell.count === 0 || val <= 0) return undefined
    const intensity = Math.min(1, 0.18 + (val / maxVal) * 0.82)
    return {
      backgroundColor:
        mode === 'count'
          ? `rgba(139, 92, 246, ${intensity.toFixed(2)})`
          : `rgba(244, 63, 94, ${intensity.toFixed(2)})`
    }
  }

  return (
    <section className="lg:col-span-6 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Grid className="w-4 h-4 text-violet-500" />
            <span>发布时间习惯热力图</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            按星期与时段统计发文节奏及对应篇均互动表现
          </p>
        </div>

        <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
          <button
            type="button"
            onClick={() => setMode('count')}
            className={`px-2 py-1 rounded-md transition ${
              mode === 'count'
                ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            发布篇数
          </button>
          <button
            type="button"
            onClick={() => setMode('avgEngagement')}
            className={`px-2 py-1 rounded-md transition ${
              mode === 'avgEngagement'
                ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            篇均互动
          </button>
        </div>
      </div>

      <div className="space-y-1.5 select-none">
        <div className="grid grid-cols-[40px_repeat(6,minmax(0,1fr))] gap-1.5 text-[10px] text-zinc-400 text-center">
          <div />
          {SLOT_LABELS.map((slot) => (
            <div key={slot} className="truncate">
              {slot}
            </div>
          ))}
        </div>

        {WEEKDAY_LABELS.map((dayLabel, wIdx) => (
          <div key={dayLabel} className="grid grid-cols-[40px_repeat(6,minmax(0,1fr))] gap-1.5 items-center">
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 text-right pr-1.5">
              {dayLabel}
            </div>
            {SLOT_LABELS.map((slotLabel, sIdx) => {
              const cell = props.cells[wIdx * 6 + sIdx]!
              const isActive = cell.count > 0
              const val = mode === 'count' ? cell.count : Math.round(cell.avgEngagement)
              const highIntensity = isActive && (mode === 'count' ? cell.count : cell.avgEngagement) / maxVal > 0.5
              return (
                <div
                  key={`${wIdx}-${sIdx}`}
                  onMouseEnter={() => setHoveredCell(cell)}
                  onMouseLeave={() => setHoveredCell(null)}
                  style={cellColorStyle(cell)}
                  title={`${dayLabel} ${slotLabel}：发布 ${cell.count} 篇，篇均互动 ${formatCompactNumber(Math.round(cell.avgEngagement))}`}
                  className={`h-7 rounded-md flex items-center justify-center text-[10px] tabular-nums transition ring-1 ring-inset ${
                    isActive
                      ? highIntensity
                        ? 'text-white font-semibold ring-black/5 dark:ring-white/10'
                        : 'text-zinc-800 dark:text-zinc-100 font-medium ring-black/5 dark:ring-white/10'
                      : 'bg-zinc-100/80 dark:bg-zinc-800/50 text-zinc-300 dark:text-zinc-600 ring-transparent'
                  }`}
                >
                  {isActive ? formatCompactNumber(val) : '·'}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        {hoveredCell ? (
          <span className="text-zinc-700 dark:text-zinc-200 tabular-nums">
            <strong>
              {WEEKDAY_LABELS[hoveredCell.weekday]} {SLOT_LABELS[hoveredCell.slot]}
            </strong>
            ：发布 {hoveredCell.count} 篇 · 篇均互动{' '}
            {formatCompactNumber(Math.round(hoveredCell.avgEngagement))} · 篇均获赞{' '}
            {formatCompactNumber(Math.round(hoveredCell.avgDiggs))}
          </span>
        ) : bestSlot ? (
          <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300 tabular-nums">
            <Flame className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span>
              黄金发布时段：
              <strong className="text-zinc-900 dark:text-zinc-100">
                {WEEKDAY_LABELS[bestSlot.weekday]} {SLOT_LABELS[bestSlot.slot]}
              </strong>
              （篇均互动 {formatCompactNumber(Math.round(bestSlot.avgEngagement))}）
            </span>
          </span>
        ) : (
          <span className="text-zinc-400">暂无时段分布数据</span>
        )}
      </div>
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart 7: Category Performance Comparison                                   */
/* -------------------------------------------------------------------------- */
function CategoryPerformanceChart(props: {
  items: PublishedCategoryPerfItem[]
  onSelectCategory: (category: string) => void
}) {
  const [metric, setMetric] = useState<'count' | 'avgEngagement'>('count')

  const sorted = useMemo(() => {
    const copy = [...props.items]
    if (metric === 'avgEngagement') {
      copy.sort((a, b) => b.avgEngagement - a.avgEngagement || b.count - a.count)
    } else {
      copy.sort((a, b) => b.count - a.count || b.totalEngagement - a.totalEngagement)
    }
    return copy.slice(0, 12)
  }, [props.items, metric])

  const maxVal = Math.max(
    1,
    ...sorted.map((c) => (metric === 'count' ? c.count : c.avgEngagement))
  )

  return (
    <section className="lg:col-span-6 rounded-2xl p-5 bg-white dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-zinc-800 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-500" />
            <span>内容分类表现对比</span>
          </h2>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            对比不同选题分类的产出占比与篇均互动，点击分类可筛选作品
          </p>
        </div>

        <div className="p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/90 flex items-center text-[11px]">
          <button
            type="button"
            onClick={() => setMetric('count')}
            className={`px-2 py-1 rounded-md transition ${
              metric === 'count'
                ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            产出篇数
          </button>
          <button
            type="button"
            onClick={() => setMetric('avgEngagement')}
            className={`px-2 py-1 rounded-md transition ${
              metric === 'avgEngagement'
                ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 font-medium shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            篇均互动
          </button>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-zinc-400">
          暂无分类统计数据
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
          {sorted.map((cat) => {
            const val = metric === 'count' ? cat.count : cat.avgEngagement
            const barPct = Math.max(4, Math.round((val / maxVal) * 100))
            return (
              <button
                key={cat.category}
                type="button"
                onClick={() => props.onSelectCategory(cat.category)}
                className="w-full group text-left space-y-1 px-2 py-1 rounded-lg hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-zinc-800 dark:text-zinc-100 group-hover:text-violet-600 dark:group-hover:text-violet-400 truncate">
                    {truncateText(cat.category, 14)}
                  </span>
                  <span className="shrink-0 flex items-center gap-2.5 tabular-nums text-[11px]">
                    <span className="text-zinc-400">
                      {cat.count} 篇 ({formatPct(cat.percentage)})
                    </span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100 min-w-[66px] text-right">
                      {metric === 'count'
                        ? `均赞 ${formatCompactNumber(Math.round(cat.avgDiggs))}`
                        : `均互动 ${formatCompactNumber(Math.round(cat.avgEngagement))}`}
                    </span>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      metric === 'count'
                        ? 'bg-gradient-to-r from-violet-500 to-indigo-500'
                        : 'bg-gradient-to-r from-emerald-500 to-teal-500'
                    }`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Main Panel                                                                 */
/* -------------------------------------------------------------------------- */
export function PublishedStatsPanel(props: PublishedStatsPanelProps) {
  const data = props.data

  if (props.loading && !data) {
    return (
      <div className="flex-1 flex items-center justify-center text-xs text-zinc-400">
        正在分析已发布作品数据…
      </div>
    )
  }

  if (!data || data.totals.postsCount === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
        <div className="w-14 h-14 rounded-2xl bg-violet-500/12 text-violet-500 flex items-center justify-center mb-4">
          <Film className="w-7 h-7" />
        </div>
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          同步你发布的视频后即可查看创作看板
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
          这里将展示你全部发布作品的趋势组合图、单条作品表现排行、互动结构占比、时长散点分析、获赞量级分布与发布时间热力图。
        </p>
        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={props.onStartSyncPosts}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-violet-500 text-white hover:bg-violet-600 transition"
          >
            立即同步我发布的视频
          </button>
          <button
            type="button"
            onClick={props.onGoToPosts}
            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition"
          >
            前往「我的发布」
          </button>
        </div>
      </div>
    )
  }

  const { totals, accountStats } = data
  const deepEngagement = totals.totalCollects + totals.totalComments + totals.totalShares

  return (
    <div className="flex-1 overflow-y-auto px-5 py-5 pb-16 space-y-5">
      {/* KPI Summary Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>已发布作品</span>
            <Film className="w-4 h-4 text-violet-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {totals.postsCount.toLocaleString()}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
            视频 {totals.videoCount} · 图集 {totals.galleryCount}
            {totals.pinnedCount > 0 ? ` · 置顶 ${totals.pinnedCount}` : ''}
            {totals.privateCount > 0 ? ` · 私密 ${totals.privateCount}` : ''}
          </div>
        </div>

        <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>累计获赞</span>
            <Heart className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {formatCompactNumber(totals.totalDiggs)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
            篇均 {formatCompactNumber(Math.round(totals.avgDiggs))} · 中位{' '}
            {formatCompactNumber(Math.round(totals.medianDiggs))}
          </div>
        </div>

        <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>累计总互动</span>
            <Activity className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
            {formatCompactNumber(totals.totalEngagement)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
            篇均互动 {formatCompactNumber(Math.round(totals.avgEngagement))} · 最高单条赞{' '}
            {formatCompactNumber(totals.maxDiggs)}
          </div>
        </div>

        {totals.hasPlayCount ? (
          <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>累计播放量</span>
              <Play className="w-4 h-4 text-sky-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {formatCompactNumber(totals.totalPlays)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
              综合互动率{' '}
              {totals.engagementPerPlayRate !== null
                ? formatPct(totals.engagementPerPlayRate)
                : '—'}
              {accountStats.followerCount !== null
                ? ` · 粉丝 ${formatCompactNumber(accountStats.followerCount)}`
                : ''}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl p-4 bg-zinc-50/90 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-zinc-800">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                {accountStats.followerCount !== null ? '粉丝与深度互动' : '深度互动（藏/评/转）'}
              </span>
              <Eye className="w-4 h-4 text-sky-500" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-900 dark:text-zinc-100 tabular-nums">
              {accountStats.followerCount !== null
                ? formatCompactNumber(accountStats.followerCount)
                : formatCompactNumber(deepEngagement)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums truncate">
              藏 {formatCompactNumber(totals.totalCollects)} · 评{' '}
              {formatCompactNumber(totals.totalComments)} · 转{' '}
              {formatCompactNumber(totals.totalShares)}
            </div>
          </div>
        )}
      </section>

      {/* Secondary quick strip */}
      <section className="rounded-xl px-4 py-2.5 bg-zinc-50/80 dark:bg-zinc-900/50 border border-zinc-200/70 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 text-[11px] text-zinc-600 dark:text-zinc-300 tabular-nums">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5 text-amber-500" />
            累计被收藏 <strong>{formatCompactNumber(totals.totalCollects)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <MessageCircle className="w-3.5 h-3.5 text-sky-500" />
            累计评论 <strong>{formatCompactNumber(totals.totalComments)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Share2 className="w-3.5 h-3.5 text-emerald-500" />
            累计分享 <strong>{formatCompactNumber(totals.totalShares)}</strong>
          </span>
          {totals.avgDurationSec > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-violet-500" />
              视频均长 <strong>{totals.avgDurationSec} 秒</strong>
            </span>
          )}
        </div>
        {accountStats.totalFavorited !== null && (
          <span className="text-zinc-500 dark:text-zinc-400">
            主页总获赞 {formatCompactNumber(accountStats.totalFavorited)}
            {accountStats.awemeCount !== null ? ` · 主页作品数 ${accountStats.awemeCount}` : ''}
          </span>
        )}
      </section>

      {/* Chart 1: Combo Trend Chart */}
      <ComboTrendChart
        monthlyTrends={data.monthlyTrends}
        yearlyTrends={data.yearlyTrends}
        hasPlayCount={totals.hasPlayCount}
        onSelectPeriod={props.onDrillDownPeriod}
      />

      {/* Row 2: Top Performing Posts + Engagement Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <PostPerformanceBarChart
          posts={data.posts}
          hasPlayCount={totals.hasPlayCount}
          onPlayPost={props.onPlayPost}
        />
        <EngagementMixDonut
          mix={data.engagementMix}
          totalEngagement={totals.totalEngagement}
          collectToLikeRate={totals.collectToLikeRate}
          commentToLikeRate={totals.commentToLikeRate}
          shareToLikeRate={totals.shareToLikeRate}
          engagementPerPlayRate={totals.engagementPerPlayRate}
        />
      </div>

      {/* Row 3: Duration Scatter/Buckets + Digg Tier Histogram */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <DurationPerformanceCard
          posts={data.posts}
          buckets={data.durationPerformance}
          onPlayPost={props.onPlayPost}
        />
        <DiggTierHistogram tiers={data.diggTiers} />
      </div>

      {/* Row 4: Posting Schedule Heatmap + Category Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <PostingHeatmap cells={data.postingHeatmap} />
        <CategoryPerformanceChart
          items={data.categoryPerformance}
          onSelectCategory={props.onDrillDownCategory}
        />
      </div>

      {/* Data Provenance Footer */}
      <div className="rounded-xl px-4 py-3 bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200/70 dark:border-zinc-800/80 flex items-start gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-zinc-400" />
        <span>
          数据来源：抖音网页端个人发布接口同步快照
          {totals.lastMetricsUpdatedAt
            ? `（最近更新于 ${formatYearMonthDate(totals.lastMetricsUpdatedAt)}）`
            : ''}
          。
          {!totals.hasPlayCount
            ? ' 说明：抖音网页端作品列表接口默认将播放量（play_count）脱敏为 0，其余点赞、评论、收藏、分享均为实时真实指标。'
            : ''}
        </span>
      </div>
    </div>
  )
}
