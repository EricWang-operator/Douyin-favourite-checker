import { useState } from 'react'
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  HelpCircle,
  LogIn,
  Plus,
  Settings,
  UserCheck,
  Users
} from 'lucide-react'
import type {
  Account,
  TimeDimension,
  TimelineSummary,
  UpdateInfo
} from '../../../shared/contracts'

interface SidebarProps {
  accounts: Account[]
  activeAccount: Account | null
  dimension: TimeDimension
  timeline: TimelineSummary
  selectedYear: number | 'unknown' | null
  selectedMonth: number | null
  updateInfo: UpdateInfo | null
  onSelectAccount: (accountId: string) => void
  onCreateAccount: () => void
  onOpenLogin: () => void
  onChangeDimension: (dim: TimeDimension) => void
  onSelectPeriod: (year: number | 'unknown' | null, month: number | null) => void
  onOpenSettings: () => void
  onOpenUpdateUrl: (url: string) => void
}

export function Sidebar(props: SidebarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [expandedYears, setExpandedYears] = useState<Record<number, boolean>>({})

  const toggleExpandYear = (year: number) => {
    setExpandedYears((prev) => ({ ...prev, [year]: !prev[year] }))
  }

  return (
    <aside className="w-64 shrink-0 flex flex-col h-full border-r border-zinc-200/70 dark:border-zinc-800/70 bg-zinc-100/70 dark:bg-zinc-900/60 backdrop-blur-xl">
      {/* macOS Traffic-Light Drag Region */}
      <div className="h-11 shrink-0 app-drag" />

      {/* Account Switcher */}
      <div className="px-3 pb-3 relative app-no-drag">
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
                      props.activeAccount?.secUid ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  />
                  <span>{props.activeAccount?.secUid ? '已绑定抖音' : '点击扫码登录'}</span>
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={props.onOpenLogin}
              title={props.activeAccount?.secUid ? '打开抖音登录/验证窗口' : '扫码登录抖音'}
              className="p-1.5 rounded-lg text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/60 transition"
            >
              {props.activeAccount?.secUid ? (
                <UserCheck className="w-4 h-4" />
              ) : (
                <LogIn className="w-4 h-4 text-rose-500" />
              )}
            </button>
          </div>

          {accountMenuOpen && (
            <div className="mt-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/60 space-y-1">
              {props.accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => {
                    props.onSelectAccount(acc.id)
                    setAccountMenuOpen(false)
                  }}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs transition ${
                    acc.id === props.activeAccount?.id
                      ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 font-medium'
                      : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700/50'
                  }`}
                >
                  <span className="truncate flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 shrink-0 opacity-70" />
                    {acc.nickname}
                  </span>
                  {acc.secUid && <span className="text-[10px] text-emerald-500">已登录</span>}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  props.onCreateAccount()
                  setAccountMenuOpen(false)
                }}
                className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700/50 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>添加新账号</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Time Dimension Switcher */}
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
            <span>按点赞年份</span>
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
            <span className="truncate" title="抖音接口未返回单条精确点赞秒数，基于分页游标时间戳估算点赞年份">
              基于分页游标估算点赞年份
            </span>
          </div>
        )}
      </div>

      {/* Year Timeline */}
      <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5 app-no-drag">
        <button
          type="button"
          onClick={() => props.onSelectPeriod(null, null)}
          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition ${
            props.selectedYear === null
              ? 'bg-rose-500 text-white font-medium shadow-xs'
              : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
          }`}
        >
          <span>全部点赞</span>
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
                      ? 'bg-rose-500 text-white font-medium shadow-xs'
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
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-medium'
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
                ? 'bg-rose-500 text-white font-medium'
                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
            }`}
          >
            <span>未知时间</span>
            <span className="tabular-nums text-[11px]">{props.timeline.unknownCount}</span>
          </button>
        )}
      </div>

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
      </div>
    </aside>
  )
}
