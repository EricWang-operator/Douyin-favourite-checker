import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  LogIn,
  LogOut,
  Plus,
  Trash2,
  Users,
  X
} from 'lucide-react'
import type { Account } from '../../../shared/contracts'
import { extractIpcErrorMessage, formatRelativeTime } from '../utils/format'

interface AccountSwitcherModalProps {
  accounts: Account[]
  activeAccountId: string | null
  busy: boolean
  initialError?: string | null
  onClose: () => void
  onSelectAccount: (accountId: string) => Promise<void>
  onAddAndLoginAccount: () => Promise<void>
  onOpenLogin: (accountId: string) => Promise<void>
  onLogoutAccount: (accountId: string) => Promise<void>
  onDeleteAccount: (accountId: string) => Promise<void>
  onStopActiveTasks: () => Promise<void>
}

export function AccountSwitcherModal(props: AccountSwitcherModalProps) {
  const [error, setError] = useState<string | null>(props.initialError ?? null)
  const [pendingKey, setPendingKey] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    setError(props.initialError ?? null)
  }, [props.initialError])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        props.onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [props.onClose])

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (pendingKey) return
    setError(null)
    setPendingKey(key)
    try {
      await fn()
    } catch (err) {
      setError(extractIpcErrorMessage(err))
    } finally {
      setPendingKey(null)
    }
  }

  const isAnyPending = pendingKey !== null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6"
      onClick={props.onClose}
    >
      <div
        className="w-full max-w-xl max-h-[84vh] rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-rose-500/12 text-rose-500 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">切换账号</h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                每个账号独立保存登录会话、点赞与收藏夹本地档案
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            aria-label="关闭切换账号窗口"
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3 text-xs flex-1">
          {props.busy && (
            <div className="px-3 py-2.5 rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                <span>当前有同步或批量任务正在运行，请先停止后再切换账号</span>
              </div>
              <button
                type="button"
                disabled={isAnyPending}
                onClick={() => void runAction('stop-tasks', props.onStopActiveTasks)}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 text-white font-medium hover:bg-amber-600 disabled:opacity-50 transition"
              >
                停止当前任务
              </button>
            </div>
          )}

          {error && (
            <div className="px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-300 flex items-start justify-between gap-2">
              <span className="leading-relaxed">{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="关闭错误提示"
                className="p-0.5 rounded hover:bg-rose-500/15 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {props.accounts.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-zinc-500 dark:text-zinc-400">
              <div className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
                还没有任何本地账号
              </div>
              <p className="text-xs">点击下方按钮添加并扫码登录你的第一个抖音账号</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {props.accounts.map((acc) => {
                const isActive = acc.id === props.activeAccountId
                const isLoggedIn = Boolean(acc.secUid && acc.lastVerifiedAt)
                const isLoggedOut = Boolean(acc.secUid && !acc.lastVerifiedAt)
                const isConfirmingDelete = confirmDeleteId === acc.id

                return (
                  <div
                    key={acc.id}
                    className={`rounded-xl border p-3 transition ${
                      isActive
                        ? 'border-rose-500/40 bg-rose-500/[0.06] dark:bg-rose-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {acc.avatarUrl ? (
                          <img
                            src={acc.avatarUrl}
                            alt={acc.nickname}
                            className="w-10 h-10 rounded-full object-cover shrink-0 bg-zinc-200 dark:bg-zinc-700"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full shrink-0 bg-gradient-to-br from-rose-500 to-pink-600 text-white flex items-center justify-center text-sm font-semibold">
                            {acc.nickname?.slice(0, 1) || '抖'}
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate max-w-[180px]">
                              {acc.nickname}
                            </span>
                            {isActive && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-rose-500 text-white">
                                <Check className="w-2.5 h-2.5" />
                                当前使用
                              </span>
                            )}
                            {isLoggedIn ? (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                已登录
                              </span>
                            ) : isLoggedOut ? (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-amber-500/12 text-amber-700 dark:text-amber-300">
                                已退出
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-zinc-200/80 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300">
                                未登录
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                            点赞 {acc.likesCount} · 收藏 {acc.collectionsCount} · 发布 {acc.postsCount}
                            {acc.lastVerifiedAt
                              ? ` · 最近验证 ${formatRelativeTime(acc.lastVerifiedAt)}`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isActive && (
                          <button
                            type="button"
                            disabled={props.busy || isAnyPending}
                            onClick={() =>
                              void runAction(`select:${acc.id}`, async () => {
                                await props.onSelectAccount(acc.id)
                                props.onClose()
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-medium hover:opacity-90 disabled:opacity-40 transition"
                          >
                            <ArrowLeftRight className="w-3 h-3" />
                            <span>切换</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={(props.busy && !isActive) || isAnyPending}
                          onClick={() =>
                            void runAction(`login:${acc.id}`, () => props.onOpenLogin(acc.id))
                          }
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium disabled:opacity-40 transition ${
                            isLoggedIn
                              ? 'bg-zinc-200/80 dark:bg-zinc-700/70 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                              : 'bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
                          }`}
                        >
                          <LogIn className="w-3 h-3" />
                          <span>{isLoggedIn ? '抖音窗口' : '扫码登录'}</span>
                        </button>

                        {isLoggedIn && (
                          <button
                            type="button"
                            disabled={props.busy || isAnyPending}
                            onClick={() =>
                              void runAction(`logout:${acc.id}`, () => props.onLogoutAccount(acc.id))
                            }
                            title="清理当前账号的抖音登录会话（保留本地归档数据）"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 font-medium transition"
                          >
                            <LogOut className="w-3 h-3" />
                            <span>退出</span>
                          </button>
                        )}

                        {!isConfirmingDelete ? (
                          <button
                            type="button"
                            disabled={isAnyPending}
                            onClick={() => setConfirmDeleteId(acc.id)}
                            title="删除账号与本地缓存"
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isAnyPending}
                              onClick={() =>
                                void runAction(`delete:${acc.id}`, async () => {
                                  await props.onDeleteAccount(acc.id)
                                  setConfirmDeleteId(null)
                                })
                              }
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 disabled:opacity-50 transition"
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              disabled={isAnyPending}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 hover:opacity-90 transition"
                            >
                              取消
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/80 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={props.busy || isAnyPending}
            onClick={() =>
              void runAction('add-login', async () => {
                await props.onAddAndLoginAccount()
                props.onClose()
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 disabled:opacity-40 shadow-xs transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>添加并登录新账号</span>
          </button>

          <button
            type="button"
            onClick={props.onClose}
            className="px-3.5 py-2 rounded-xl bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-medium hover:bg-zinc-200 dark:hover:bg-zinc-700 transition"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}
