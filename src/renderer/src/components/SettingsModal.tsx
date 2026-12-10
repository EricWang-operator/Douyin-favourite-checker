import { useState } from 'react'
import {
  ArrowLeftRight,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X
} from 'lucide-react'
import {
  GITHUB_REPO_URL,
  type Account,
  type ExportFormat,
  type LibraryScope,
  type Preferences,
  type SyncSpeed,
  type ThemePreference,
  type TimeDimension,
  type UpdateInfo
} from '../../../shared/contracts'
import { extractIpcErrorMessage } from '../utils/format'

interface SettingsModalProps {
  appVersion: string
  preferences: Preferences
  activeAccount: Account | null
  updateInfo: UpdateInfo | null
  busy: boolean
  onClose: () => void
  onOpenAccountSwitcher: () => void
  onUpdatePreferences: (patch: Partial<Preferences>) => void
  onOpenLogin: () => void
  onVerifyAccount: () => Promise<void>
  onLogoutAccount: () => Promise<void>
  onDeleteAccount: () => Promise<void>
  onResetHistoryCursor: (scope: LibraryScope) => Promise<void>
  onExportWorks: (format: ExportFormat) => Promise<void>
  onOpenDataDir: () => void
  onExportDiagnostics: () => Promise<void>
  onCheckUpdates: () => Promise<void>
  onOpenExternal: (url: string) => void
}

export function SettingsModal(props: SettingsModalProps) {
  const [busyMessage, setBusyMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setErrorMessage(null)
    setBusyMessage(label)
    try {
      await fn()
    } catch (err) {
      setErrorMessage(extractIpcErrorMessage(err))
    } finally {
      setTimeout(() => setBusyMessage(null), 2000)
    }
  }

  const isLoggedIn = Boolean(props.activeAccount?.secUid && props.activeAccount?.lastVerifiedAt)
  const isLoggedOut = Boolean(props.activeAccount?.secUid && !props.activeAccount?.lastVerifiedAt)

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-6"
      onClick={props.onClose}
    >
      <div
        className="w-full max-w-xl max-h-[85vh] rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">偏好设置与数据管理</h2>
          <button
            type="button"
            onClick={props.onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-6 text-xs">
          {busyMessage && (
            <div className="px-3 py-2 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-300 font-medium">
              {busyMessage}
            </div>
          )}

          {errorMessage && (
            <div className="px-3 py-2 rounded-lg bg-amber-500/12 border border-amber-500/25 text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="p-0.5 rounded hover:bg-amber-500/20"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Appearance & Defaults */}
          <section className="space-y-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              外观与默认视图
            </h3>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="font-medium text-zinc-800 dark:text-zinc-200">界面主题</div>
                <div className="text-[11px] text-zinc-500">跟随 macOS 系统深浅模式或手动锁定</div>
              </div>
              <select
                value={props.preferences.theme}
                onChange={(e) =>
                  props.onUpdatePreferences({ theme: e.target.value as ThemePreference })
                }
                className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
              >
                <option value="system">跟随系统</option>
                <option value="light">浅色模式</option>
                <option value="dark">深色模式</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="font-medium text-zinc-800 dark:text-zinc-200">默认分年维度</div>
                <div className="text-[11px] text-zinc-500">启动后左侧时间轴默认展开的维度</div>
              </div>
              <select
                value={props.preferences.defaultDimension}
                onChange={(e) =>
                  props.onUpdatePreferences({ defaultDimension: e.target.value as TimeDimension })
                }
                className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
              >
                <option value="liked">按点赞/收藏年份（估算）</option>
                <option value="published">按作品发布年份</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="font-medium text-zinc-800 dark:text-zinc-200">历史同步速度</div>
                <div className="text-[11px] text-zinc-500">
                  极速约 80–120 条/秒，若触发平台限流会自动降速重试
                </div>
              </div>
              <select
                value={props.preferences.syncSpeed}
                onChange={(e) =>
                  props.onUpdatePreferences({ syncSpeed: e.target.value as SyncSpeed })
                }
                className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
              >
                <option value="fast">极速模式（推荐）</option>
                <option value="balanced">标准模式</option>
                <option value="safe">保守模式</option>
              </select>
            </div>
          </section>

          {/* Account */}
          <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 truncate">
                  {props.activeAccount
                    ? `当前账号（${props.activeAccount.nickname}）`
                    : '账号管理'}
                </h3>
                {props.activeAccount && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium shrink-0 ${
                      isLoggedIn
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : isLoggedOut
                          ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                          : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {isLoggedIn ? '已登录' : isLoggedOut ? '已退出' : '未登录'}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  props.onClose()
                  props.onOpenAccountSwitcher()
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 font-medium transition shrink-0"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>切换账号</span>
              </button>
            </div>

            {props.activeAccount && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={props.onOpenLogin}
                  className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium transition"
                >
                  打开抖音窗口
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void runAction('正在核验抖音登录状态…', () => props.onVerifyAccount())
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>核验登录身份</span>
                </button>
                <button
                  type="button"
                  disabled={props.busy}
                  onClick={() =>
                    void runAction('正在重置点赞断点…', () => props.onResetHistoryCursor('likes'))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-700 dark:text-zinc-200 font-medium transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重置点赞断点</span>
                </button>
                <button
                  type="button"
                  disabled={props.busy}
                  onClick={() =>
                    void runAction('正在重置收藏断点…', () =>
                      props.onResetHistoryCursor('collections')
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-700 dark:text-zinc-200 font-medium transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重置收藏断点</span>
                </button>
                <button
                  type="button"
                  disabled={props.busy}
                  onClick={() =>
                    void runAction('正在重置发布断点…', () => props.onResetHistoryCursor('posts'))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-700 dark:text-zinc-200 font-medium transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重置发布断点</span>
                </button>
                <button
                  type="button"
                  disabled={props.busy}
                  onClick={() =>
                    void runAction('正在清理登录会话…', () => props.onLogoutAccount())
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-40 font-medium transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>清理登录会话</span>
                </button>
                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-medium transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>删除账号与本地缓存</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false)
                      void runAction('正在删除账号…', () => props.onDeleteAccount())
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 transition"
                  >
                    <span>确认永久删除本地数据</span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Export & Diagnostics */}
          <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              数据导出与排错
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!props.activeAccount}
                onClick={() =>
                  void runAction('正在导出 JSON…', () => props.onExportWorks('json'))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-700 dark:text-zinc-200 font-medium transition"
              >
                <FileJson className="w-3.5 h-3.5" />
                <span>导出当前筛选为 JSON</span>
              </button>
              <button
                type="button"
                disabled={!props.activeAccount}
                onClick={() =>
                  void runAction('正在导出 CSV…', () => props.onExportWorks('csv'))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-700 dark:text-zinc-200 font-medium transition"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>导出当前筛选为 CSV</span>
              </button>
              <button
                type="button"
                onClick={props.onOpenDataDir}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium transition"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>打开数据目录</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void runAction('正在生成脱敏诊断日志…', props.onExportDiagnostics)
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium transition"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>导出脱敏诊断日志</span>
              </button>
            </div>
          </section>

          {/* About & Updates */}
          <section className="space-y-2.5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium text-zinc-800 dark:text-zinc-200">
                  Douyin Favourite Checker v{props.appVersion}
                </div>
                <div className="text-[11px] text-zinc-500">
                  开源协议 MIT · 架构参考 Hannah2227/douyin-favorite-MyLike
                </div>
              </div>
              <button
                type="button"
                onClick={() => void runAction('正在检查 GitHub Releases…', props.onCheckUpdates)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>检查更新</span>
              </button>
            </div>
            {props.updateInfo && (
              <div className="text-[11px] text-zinc-500">
                {props.updateInfo.error
                  ? `检查更新失败：${props.updateInfo.error}`
                  : props.updateInfo.hasUpdate
                    ? `发现新版本 v${props.updateInfo.latestVersion}`
                    : '当前已是最新版本'}
              </div>
            )}
            <button
              type="button"
              onClick={() => props.onOpenExternal(GITHUB_REPO_URL)}
              className="text-[11px] text-rose-500 hover:underline"
            >
              访问 GitHub 开源仓库 →
            </button>
          </section>
        </div>
      </div>
    </div>
  )
}
