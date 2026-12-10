import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  BarChart3,
  Bookmark,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Film,
  Folder,
  FolderOpen,
  Heart,
  HelpCircle,
  LogIn,
  Moon,
  Plus,
  Settings,
  Sun,
  UserCheck
} from 'lucide-react'
import type {
  Account,
  AppView,
  CollectionFolder,
  ThemePreference,
  TimeDimension,
  TimelineSummary,
  UpdateInfo
} from '../../../shared/contracts'

interface SidebarProps {
  accounts: Account[]
  activeAccount: Account | null
  activeView: AppView
  likesTotalCount: number
  collectionsTotalCount: number
  postsTotalCount: number
  collectionFolders: CollectionFolder[]
  selectedFolderId: string | null
  dimension: TimeDimension
  timeline: TimelineSummary
  selectedYear: number | 'unknown' | null
  selectedMonth: number | null
  isDark: boolean
  updateInfo: UpdateInfo | null
  busy: boolean
  onSelectAccount: (accountId: string) => void
  onOpenAccountSwitcher: () => void
  onAddAndLoginAccount: () => void
  onOpenLogin: () => void
  onChangeView: (view: AppView) => void
  onSelectFolder: (folderId: string | null) => void
  onChangeDimension: (dim: TimeDimension) => void
  onSelectPeriod: (year: number | 'unknown' | null, month: number | null) => void
  onChangeTheme: (theme: ThemePreference) => void
  onOpenSettings: () => void
  onOpenUpdateUrl: (url: string) => void
}

export function Sidebar(props: SidebarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [expandedYears, setExpandedYears] = useState<Record<number, boolean>>({})
  const accountCardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setExpandedYears({})
  }, [props.activeAccount?.id])

  useEffect(() => {
    if (!accountMenuOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (accountCardRef.current && !accountCardRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [accountMenuOpen])

  const toggleExpandYear = (year: number) => {
    setExpandedYears((prev) => ({ ...prev, [year]: !prev[year] }))
  }

  const isCollections = props.activeView === 'collections'
  const isPosts = props.activeView === 'posts'
  const scopeLabel = isCollections ? '收藏' : isPosts ? '发布' : '点赞'
  const isLoggedIn = Boolean(props.activeAccount?.secUid && props.activeAccount?.lastVerifiedAt)
  const isLoggedOut = Boolean(props.activeAccount?.secUid && !props.activeAccount?.lastVerifiedAt)

  return (
    <aside className="w-64 shrink-0 flex flex-col h-full border-r border-zinc-200/70 dark:border-zinc-800/70 bg-zinc-100/70 dark:bg-zinc-900/60 backdrop-blur-xl">
      {/* macOS Traffic-Light Drag Region */}
      <div className="h-11 shrink-0 app-drag" />

      {/* Account Switcher */}
      <div ref={accountCardRef} className="px-3 pb-2.5 relative app-no-drag">
        <div className="rounded-xl bg-white/75 dark:bg-zinc-800/70 border border-zinc-200/80 dark:border-zinc-700/60 p-2.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((v) => !v)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg hover:bg-zinc-100/70 dark:hover:bg-zinc-700/40 p-1 -m-1 transition"
            >
              {props.activeAccount?.avatarUrl ? (
                <img
                  src={props.activeAccount.avatarUrl}
                  alt={props.activeAccount.nickname}
                  className="w-8 h-8 rounded-full object-cover shrink-0 bg-zinc-200 dark:bg-zinc-700"
                />
              ) : (
                <div className="w-8 h-8 rounded-full shrink-0 bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center text-xs font-semibold">
                  {props.activeAccount?.nickname?.slice(0, 1) || '抖'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate text-zinc-900 dark:text-zinc-100">
                  {props.activeAccount ? props.activeAccount.nickname : '尚未添加账号'}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isLoggedIn ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <span className="truncate">
                    {isLoggedIn ? '已登录' : isLoggedOut ? '已退出 · 点击重登' : '点击扫码登录'}
                  </span>
                </div>
              </div>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform ${
                  accountMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          <div className="mt-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-700/50 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false)
                props.onOpenAccountSwitcher()
              }}
              title="切换账号 (⌘⇧A)"
              className="flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-zinc-100/90 dark:bg-zinc-700/50 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition"
            >
              <ArrowLeftRight className="w-3 h-3 shrink-0" />
              <span>切换账号</span>
              {props.accounts.length > 1 && (
                <span className="px-1 rounded-full text-[10px] tabular-nums bg-zinc-200/90 dark:bg-zinc-600 text-zinc-700 dark:text-zinc-100">
                  {props.accounts.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={props.onOpenLogin}
              title={isLoggedIn ? '打开抖音登录/验证窗口' : '扫码登录抖音'}
              className={`flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition ${
                isLoggedIn
                  ? 'bg-zinc-100/90 dark:bg-zinc-700/50 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/80 dark:hover:bg-zinc-700'
                  : 'bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
              }`}
            >
              {isLoggedIn ? (
                <UserCheck className="w-3 h-3 shrink-0" />
              ) : (
                <LogIn className="w-3 h-3 shrink-0" />
              )}
              <span>{isLoggedIn ? '抖音窗口' : '扫码登录'}</span>
            </button>
          </div>

          {accountMenuOpen && (
            <div className="mt-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/60 space-y-1">
              {props.accounts.map((acc) => {
                const isAccActive = acc.id === props.activeAccount?.id
                const isAccLoggedIn = Boolean(acc.secUid && acc.lastVerifiedAt)
                const isAccLoggedOut = Boolean(acc.secUid && !acc.lastVerifiedAt)
                return (
                  <button
                    key={acc.id}
                    type="button"
                    disabled={props.busy && !isAccActive}
                    title={props.busy && !isAccActive ? '请先停止当前同步或批量任务' : undefined}
                    onClick={() => {
                      if (!isAccActive) {
                        props.onSelectAccount(acc.id)
                      }
                      setAccountMenuOpen(false)
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs transition disabled:opacity-45 disabled:cursor-not-allowed ${
                      isAccActive
                        ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 font-medium'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700/50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                      {acc.avatarUrl ? (
                        <img
                          src={acc.avatarUrl}
                          alt={acc.nickname}
                          className="w-4 h-4 rounded-full object-cover shrink-0 bg-zinc-200 dark:bg-zinc-700"
                        />
                      ) : (
                        <span className="w-4 h-4 rounded-full shrink-0 bg-gradient-to-br from-rose-500 to-pink-600 text-white text-[9px] font-semibold flex items-center justify-center">
                          {acc.nickname?.slice(0, 1) || '抖'}
                        </span>
                      )}
                      <span className="truncate">{acc.nickname}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] text-zinc-400 tabular-nums">
                        {acc.likesCount}/{acc.collectionsCount}/{acc.postsCount}
                      </span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isAccLoggedIn
                            ? 'bg-emerald-500'
                            : isAccLoggedOut
                              ? 'bg-amber-500'
                              : 'bg-zinc-400'
                        }`}
                      />
                      {isAccActive && <Check className="w-3 h-3 text-rose-500" />}
                    </span>
                  </button>
                )
              })}

              <div className="pt-1 border-t border-zinc-200/70 dark:border-zinc-700/50 space-y-0.5">
                <button
                  type="button"
                  disabled={props.busy}
                  title={props.busy ? '请先停止当前同步或批量任务' : undefined}
                  onClick={() => {
                    setAccountMenuOpen(false)
                    props.onAddAndLoginAccount()
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-45 disabled:cursor-not-allowed transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加并登录新账号</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false)
                    props.onOpenAccountSwitcher()
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700/50 transition"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>管理全部账号…</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Primary Section Navigation */}
      <nav aria-label="主导航" className="px-2 pb-2 space-y-0.5 app-no-drag">
        <button
          type="button"
          onClick={() => props.onChangeView('likes')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
            props.activeView === 'likes'
              ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 font-semibold'
              : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
          }`}
        >
          <span className="flex items-center gap-2">
            <Heart
              className={`w-3.5 h-3.5 ${props.activeView === 'likes' ? 'fill-current' : ''}`}
            />
            <span>我的点赞</span>
          </span>
          <span className="text-[11px] tabular-nums opacity-75">{props.likesTotalCount}</span>
        </button>

        <button
          type="button"
          onClick={() => props.onChangeView('collections')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
            props.activeView === 'collections'
              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold'
              : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
          }`}
        >
          <span className="flex items-center gap-2">
            <Bookmark
              className={`w-3.5 h-3.5 ${props.activeView === 'collections' ? 'fill-current' : ''}`}
            />
            <span>我的收藏夹</span>
          </span>
          <span className="text-[11px] tabular-nums opacity-75">{props.collectionsTotalCount}</span>
        </button>

        <button
          type="button"
          onClick={() => props.onChangeView('posts')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
            props.activeView === 'posts'
              ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 font-semibold'
              : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
          }`}
        >
          <span className="flex items-center gap-2">
            <Film className="w-3.5 h-3.5" />
            <span>我的发布</span>
          </span>
          <span className="text-[11px] tabular-nums opacity-75">{props.postsTotalCount}</span>
        </button>

        <button
          type="button"
          onClick={() => props.onChangeView('stats')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
            props.activeView === 'stats'
              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
              : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
          }`}
        >
          <span className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>数据统计</span>
          </span>
          <span className="text-[10px] opacity-60">⌘4</span>
        </button>
      </nav>

      <div className="mx-3 border-t border-zinc-200/70 dark:border-zinc-800/70 mb-2" />

      {/* Contextual Area: Folders + Timeline for Likes/Collections, or Summary Note for Stats */}
      {props.activeView === 'stats' ? (
        <div className="flex-1 overflow-y-auto px-3 py-1 space-y-3 app-no-drag">
          <div className="rounded-xl p-3 bg-white/60 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/50 space-y-2 text-[11px] text-zinc-600 dark:text-zinc-300 leading-relaxed">
            <div className="font-semibold text-zinc-800 dark:text-zinc-100">统计说明</div>
            <p>
              汇总本地已归档的点赞、收藏与个人发布作品数据，提供趋势对比、互动构成、时长散点、发布热力图与多维排行可视化分析。
            </p>
            <p className="text-zinc-500 dark:text-zinc-400">
              提示：点击图表中的年份、博主、分类或柱状图单条作品均可直接下钻查看或播放。
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Custom Collection Folders List (when in collections view) */}
          {isCollections && (
            <div className="px-2 pb-2 space-y-0.5 max-h-40 overflow-y-auto app-no-drag">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                收藏夹分组
              </div>
              <button
                type="button"
                onClick={() => props.onSelectFolder(null)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
                  props.selectedFolderId === null
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-medium'
                    : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">全部收藏</span>
                </span>
                <span className="text-[11px] tabular-nums opacity-75">
                  {props.collectionsTotalCount}
                </span>
              </button>

              {props.collectionFolders.map((folder) => {
                const isSelected = props.selectedFolderId === folder.folderId
                const displayCount = folder.syncedCount > 0 ? folder.syncedCount : folder.remoteCount
                return (
                  <button
                    key={folder.folderId}
                    type="button"
                    onClick={() => props.onSelectFolder(folder.folderId)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
                      isSelected
                        ? 'bg-amber-500 text-white font-medium shadow-xs'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <Folder className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      <span className="truncate">{folder.name}</span>
                    </span>
                    <span className="text-[11px] tabular-nums opacity-80 shrink-0 ml-1">
                      {displayCount}
                    </span>
                  </button>
                )
              })}

              {props.collectionFolders.length === 0 && (
                <div className="px-2.5 py-1 text-[11px] text-zinc-400">
                  同步收藏夹后将自动显示自定义分组
                </div>
              )}
              <div className="mx-1 pt-1.5 border-b border-zinc-200/70 dark:border-zinc-800/70" />
            </div>
          )}

          {/* Time Dimension Switcher */}
          {isPosts ? (
            <div className="px-3 pb-2 app-no-drag">
              <div className="px-2.5 py-1.5 rounded-lg bg-violet-500/10 text-violet-700 dark:text-violet-300 text-[11px] font-medium flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>按作品发布年份归档</span>
              </div>
            </div>
          ) : (
            <div className="px-3 pb-2 app-no-drag">
              <div className="p-0.5 rounded-lg bg-zinc-200/75 dark:bg-zinc-800/90 grid grid-cols-2 gap-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => props.onChangeDimension('liked')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition ${
                    props.dimension === 'liked'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>按{scopeLabel}年份</span>
                </button>
                <button
                  type="button"
                  onClick={() => props.onChangeDimension('published')}
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-md font-medium transition ${
                    props.dimension === 'published'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>按发布年份</span>
                </button>
              </div>
              {props.dimension === 'liked' && (
                <div className="mt-1.5 px-1 flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <HelpCircle className="w-3 h-3 shrink-0" />
                  <span
                    className="truncate"
                    title={`基于分页游标时间戳估算${scopeLabel}年份，无游标时间戳时按发布年份兜底`}
                  >
                    基于游标估算{scopeLabel}年份
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Year Timeline */}
          <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5 app-no-drag">
            <button
              type="button"
              onClick={() => props.onSelectPeriod(null, null)}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition ${
                props.selectedYear === null
                  ? isCollections
                    ? 'bg-amber-500 text-white font-medium shadow-xs'
                    : isPosts
                      ? 'bg-violet-500 text-white font-medium shadow-xs'
                      : 'bg-rose-500 text-white font-medium shadow-xs'
                  : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
              }`}
            >
              <span>全部{scopeLabel}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                  props.selectedYear === null
                    ? 'bg-white/20 text-white'
                    : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {props.timeline.totalCount}
              </span>
            </button>

            {props.timeline.years.map((yb) => {
              const isYearSelected = props.selectedYear === yb.year && props.selectedMonth === null
              const isExpanded = expandedYears[yb.year] ?? props.selectedYear === yb.year
              return (
                <div key={yb.year} className="space-y-0.5">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => toggleExpandYear(yb.year)}
                      className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50"
                      aria-label={`展开 ${yb.year} 年月份`}
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        props.onSelectPeriod(yb.year, null)
                        setExpandedYears((prev) => ({ ...prev, [yb.year]: true }))
                      }}
                      className={`flex-1 flex items-center justify-between px-2 py-1.5 rounded-lg text-xs transition ${
                        isYearSelected
                          ? isCollections
                            ? 'bg-amber-500 text-white font-medium shadow-xs'
                            : isPosts
                              ? 'bg-violet-500 text-white font-medium shadow-xs'
                              : 'bg-rose-500 text-white font-medium shadow-xs'
                          : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                      }`}
                    >
                      <span className="font-medium tabular-nums">{yb.year} 年</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                          isYearSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        {yb.count}
                      </span>
                    </button>
                  </div>

                  {isExpanded && yb.months.length > 0 && (
                    <div className="pl-6 pr-1 space-y-0.5">
                      {yb.months.map((mb) => {
                        const isMonthSelected =
                          props.selectedYear === yb.year && props.selectedMonth === mb.month
                        return (
                          <button
                            key={mb.month}
                            type="button"
                            onClick={() => props.onSelectPeriod(yb.year, mb.month)}
                            className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] transition ${
                              isMonthSelected
                                ? isCollections
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium'
                                  : isPosts
                                    ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 font-medium'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-medium'
                                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50'
                            }`}
                          >
                            <span className="tabular-nums">{mb.month} 月</span>
                            <span className="tabular-nums opacity-75">{mb.count}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}

            {props.timeline.unknownCount > 0 && (
              <button
                type="button"
                onClick={() => props.onSelectPeriod('unknown', null)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition ${
                  props.selectedYear === 'unknown'
                    ? isCollections
                      ? 'bg-amber-500 text-white font-medium'
                      : isPosts
                        ? 'bg-violet-500 text-white font-medium'
                        : 'bg-rose-500 text-white font-medium'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                }`}
              >
                <span>未知时间</span>
                <span className="tabular-nums text-[11px]">{props.timeline.unknownCount}</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* Footer */}
      <div className="p-2.5 border-t border-zinc-200/70 dark:border-zinc-800/70 space-y-1.5 app-no-drag">
        {props.updateInfo?.hasUpdate && props.updateInfo.releaseUrl && (
          <button
            type="button"
            onClick={() => props.onOpenUpdateUrl(props.updateInfo!.releaseUrl!)}
            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-500/20 transition"
          >
            <span className="flex items-center gap-1.5">
              <Download className="w-3.5 h-3.5" />
              <span>发现新版本 v{props.updateInfo.latestVersion}</span>
            </span>
          </button>
        )}
        <button
          type="button"
          onClick={props.onOpenSettings}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800/70 transition"
        >
          <span className="flex items-center gap-2">
            <Settings className="w-4 h-4" />
            <span>设置与数据导出</span>
          </span>
          <span className="text-[10px] text-zinc-400">⌘,</span>
        </button>

        {/* Bottom-left Light / Dark Mode Switcher */}
        <div
          role="group"
          aria-label="白天与黑夜外观模式切换"
          title="切换白天 / 黑夜模式 (⌘⇧L)"
          className="p-0.5 rounded-lg bg-zinc-200/75 dark:bg-zinc-800/90 grid grid-cols-2 gap-0.5 text-xs"
        >
          <button
            type="button"
            aria-pressed={!props.isDark}
            onClick={() => props.onChangeTheme('light')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md font-medium transition ${
              !props.isDark
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <Sun className={`w-3.5 h-3.5 ${!props.isDark ? 'text-amber-500' : ''}`} />
            <span>白天</span>
          </button>
          <button
            type="button"
            aria-pressed={props.isDark}
            onClick={() => props.onChangeTheme('dark')}
            className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md font-medium transition ${
              props.isDark
                ? 'bg-zinc-700 text-zinc-100 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Moon className={`w-3.5 h-3.5 ${props.isDark ? 'text-sky-400' : ''}`} />
            <span>黑夜</span>
          </button>
        </div>
      </div>
    </aside>
  )
}
