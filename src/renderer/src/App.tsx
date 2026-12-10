import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppSnapshot,
  AttentionKind,
  ExportFormat,
  MediaType,
  SortOrder,
  SyncSpeed,
  TimeDimension,
  TimelineSummary,
  UpdateInfo,
  WorkListItem,
  WorksQuery
} from '../../shared/contracts'
import { EmptyState } from './components/EmptyState'
import { PlayerModal } from './components/PlayerModal'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar } from './components/Sidebar'
import { SyncBanner } from './components/SyncBanner'
import { Toolbar } from './components/Toolbar'
import { VideoGrid } from './components/VideoGrid'

const EMPTY_TIMELINE: TimelineSummary = { totalCount: 0, unknownCount: 0, years: [] }
const PAGE_SIZE = 120

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null)
  const [dimension, setDimension] = useState<TimeDimension>('liked')
  const [timeline, setTimeline] = useState<TimelineSummary>(EMPTY_TIMELINE)
  const [selectedYear, setSelectedYear] = useState<number | 'unknown' | null>(null)
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null)
  const [mediaType, setMediaType] = useState<'all' | MediaType>('all')
  const [sort, setSort] = useState<SortOrder>('liked_desc')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [items, setItems] = useState<WorkListItem[]>([])
  const [totalMatching, setTotalMatching] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)

  const [attention, setAttention] = useState<AttentionKind | null>(null)
  const [syncRefreshTick, setSyncRefreshTick] = useState(0)
  const [activePlayerIndex, setActivePlayerIndex] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const lastSyncRefreshRef = useRef(0)
  const wasSyncRunningRef = useRef(false)

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 220)
    return () => clearTimeout(timer)
  }, [search])

  // Apply theme class to <html>
  useEffect(() => {
    const pref = snapshot?.preferences.theme ?? 'system'
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = pref === 'dark' || (pref === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [snapshot?.preferences.theme])

  const activeAccount = useMemo(
    () => snapshot?.accounts.find((a) => a.id === snapshot.activeAccountId) ?? null,
    [snapshot]
  )

  const currentQuery = useMemo<WorksQuery | null>(() => {
    if (!activeAccount) return null
    return {
      accountId: activeAccount.id,
      dimension,
      year: selectedYear,
      month: selectedMonth,
      mediaType,
      search: debouncedSearch,
      sort,
      offset: 0,
      limit: PAGE_SIZE
    }
  }, [activeAccount, dimension, selectedYear, selectedMonth, mediaType, debouncedSearch, sort])

  const refreshTimeline = useCallback(async (accountId: string, dim: TimeDimension) => {
    const summary = await window.dfc.getTimeline(accountId, dim)
    setTimeline(summary)
  }, [])

  const refreshFirstPage = useCallback(async (query: WorksQuery) => {
    const res = await window.dfc.queryWorks({ ...query, offset: 0, limit: PAGE_SIZE })
    setItems(res.items)
    setTotalMatching(res.total)
  }, [])

  const loadMore = useCallback(async () => {
    if (!currentQuery || loadingMore || items.length >= totalMatching) return
    setLoadingMore(true)
    try {
      const res = await window.dfc.queryWorks({
        ...currentQuery,
        offset: items.length,
        limit: PAGE_SIZE
      })
      setItems((prev) => [...prev, ...res.items])
      setTotalMatching(res.total)
    } finally {
      setLoadingMore(false)
    }
  }, [currentQuery, loadingMore, items.length, totalMatching])

  // Initial snapshot & subscriptions
  useEffect(() => {
    let mounted = true
    void window.dfc.getSnapshot().then((snap) => {
      if (!mounted) return
      setSnapshot(snap)
      setDimension(snap.preferences.defaultDimension)
      if (snap.preferences.autoCheckUpdates) {
        void window.dfc.checkForUpdates().then((info) => {
          if (mounted) setUpdateInfo(info)
        })
      }
    })

    const unsubSnap = window.dfc.onSnapshot((snap) => {
      setSnapshot(snap)
      if (snap.syncState?.status !== 'running') {
        setSyncRefreshTick((t) => t + 1)
      }
    })
    const unsubSync = window.dfc.onSyncProgress((syncState) => {
      setSnapshot((prev) => (prev ? { ...prev, syncState } : prev))
      if (syncState.attentionRequired) {
        setAttention(syncState.attentionRequired)
      } else if (syncState.status === 'running') {
        setAttention(null)
      }

      const now = Date.now()
      const isRunning = syncState.status === 'running'
      if (isRunning) {
        wasSyncRunningRef.current = true
        if (now - lastSyncRefreshRef.current >= 2500) {
          lastSyncRefreshRef.current = now
          setSyncRefreshTick((t) => t + 1)
        }
      } else if (wasSyncRunningRef.current || syncState.status === 'completed') {
        wasSyncRunningRef.current = false
        lastSyncRefreshRef.current = now
        setSyncRefreshTick((t) => t + 1)
      }
    })
    const unsubAttention = window.dfc.onAttention((ev) => {
      setAttention(ev.kind)
    })

    return () => {
      mounted = false
      unsubSnap()
      unsubSync()
      unsubAttention()
    }
  }, [])

  // Handle menu commands
  useEffect(() => {
    return window.dfc.onMenuCommand((cmd) => {
      if (cmd === 'view:focusSearch') {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      } else if (cmd === 'app:openSettings') {
        setSettingsOpen(true)
      } else if (cmd === 'view:toggleTheme' && snapshot) {
        const nextTheme = snapshot.preferences.theme === 'dark' ? 'light' : 'dark'
        void window.dfc.updatePreferences({ theme: nextTheme })
      } else if (cmd === 'sync:head' && activeAccount) {
        void window.dfc.startSync(activeAccount.id, 'head')
      } else if (cmd === 'sync:history' && activeAccount) {
        void window.dfc.startSync(activeAccount.id, 'history')
      } else if (cmd === 'export:works' && currentQuery) {
        void window.dfc.exportWorks(currentQuery, 'json')
      } else if (cmd === 'app:checkUpdates') {
        setSettingsOpen(true)
        void window.dfc.checkForUpdates().then(setUpdateInfo)
      }
    })
  }, [snapshot, activeAccount, currentQuery])

  // Refresh timeline & items whenever account, filter, or throttled sync tick changes
  useEffect(() => {
    if (!activeAccount) {
      setTimeline(EMPTY_TIMELINE)
      setItems([])
      setTotalMatching(0)
      return
    }
    void refreshTimeline(activeAccount.id, dimension)
  }, [activeAccount?.id, dimension, syncRefreshTick, refreshTimeline])

  useEffect(() => {
    if (!currentQuery) return
    void refreshFirstPage(currentQuery)
  }, [currentQuery, syncRefreshTick, refreshFirstPage])

  const heading = useMemo(() => {
    const dimLabel = dimension === 'liked' ? '点赞' : '发布'
    if (selectedYear === 'unknown') return `未知时间 · ${dimLabel}`
    if (typeof selectedYear === 'number') {
      return selectedMonth
        ? `${selectedYear} 年 ${selectedMonth} 月${dimLabel}`
        : `${selectedYear} 年${dimLabel}`
    }
    return '全部点赞'
  }, [dimension, selectedYear, selectedMonth])

  const handleRandomPick = async () => {
    if (!currentQuery) return
    const randomItem = await window.dfc.getRandomWork(currentQuery)
    if (!randomItem) return
    const existingIdx = items.findIndex((i) => i.awemeId === randomItem.awemeId)
    if (existingIdx >= 0) {
      setActivePlayerIndex(existingIdx)
    } else {
      setItems((prev) => [randomItem, ...prev])
      setActivePlayerIndex(0)
    }
  }

  const activePlayerItem =
    activePlayerIndex !== null && activePlayerIndex >= 0 && activePlayerIndex < items.length
      ? items[activePlayerIndex]
      : null

  return (
    <div className="flex h-full w-full overflow-hidden">
      <Sidebar
        accounts={snapshot?.accounts ?? []}
        activeAccount={activeAccount}
        dimension={dimension}
        timeline={timeline}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        updateInfo={updateInfo}
        onSelectAccount={(id) => {
          setSelectedYear(null)
          setSelectedMonth(null)
          void window.dfc.selectAccount(id)
        }}
        onCreateAccount={() => {
          setSelectedYear(null)
          setSelectedMonth(null)
          void window.dfc.createAccount()
        }}
        onOpenLogin={() => void window.dfc.openLogin(activeAccount?.id)}
        onChangeDimension={(dim) => {
          setDimension(dim)
          setSelectedYear(null)
          setSelectedMonth(null)
          setSort(dim === 'liked' ? 'liked_desc' : 'published_desc')
        }}
        onSelectPeriod={(yr, mo) => {
          setSelectedYear(yr)
          setSelectedMonth(mo)
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenUpdateUrl={(url) => void window.dfc.openExternal(url)}
      />

      <main className="flex-1 flex flex-col min-w-0 bg-white dark:bg-zinc-950">
        <Toolbar
          heading={heading}
          totalMatching={totalMatching}
          search={search}
          searchInputRef={searchInputRef}
          mediaType={mediaType}
          sort={sort}
          dimension={dimension}
          syncSpeed={snapshot?.preferences.syncSpeed ?? 'fast'}
          syncState={snapshot?.syncState ?? null}
          hasAccount={Boolean(activeAccount)}
          onSearchChange={setSearch}
          onMediaTypeChange={setMediaType}
          onSortChange={setSort}
          onSyncSpeedChange={(speed: SyncSpeed) =>
            void window.dfc.updatePreferences({ syncSpeed: speed })
          }
          onRandomPick={() => void handleRandomPick()}
          onStartHeadSync={() => activeAccount && void window.dfc.startSync(activeAccount.id, 'head')}
          onStartHistorySync={() =>
            activeAccount && void window.dfc.startSync(activeAccount.id, 'history')
          }
          onPauseSync={() => void window.dfc.pauseSync(activeAccount?.id)}
        />

        <SyncBanner
          syncState={snapshot?.syncState ?? null}
          attention={attention}
          onOpenDouyinWindow={() => void window.dfc.openLogin(activeAccount?.id)}
          onResumeHistory={() =>
            activeAccount && void window.dfc.startSync(activeAccount.id, 'history')
          }
          onStopSync={() => void window.dfc.stopSync(activeAccount?.id)}
        />

        {items.length > 0 ? (
          <VideoGrid
            items={items}
            dimension={dimension}
            hasMore={items.length < totalMatching}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMore()}
            onSelectWork={(item) => {
              const idx = items.findIndex((i) => i.awemeId === item.awemeId)
              if (idx >= 0) setActivePlayerIndex(idx)
            }}
            onOpenInBrowser={(awemeId) => void window.dfc.openInBrowser(awemeId)}
          />
        ) : (
          <EmptyState
            activeAccount={activeAccount}
            hasFilter={Boolean(selectedYear !== null || mediaType !== 'all' || debouncedSearch)}
            onOpenLogin={() => void window.dfc.openLogin(activeAccount?.id)}
            onStartHistorySync={() =>
              activeAccount && void window.dfc.startSync(activeAccount.id, 'history')
            }
            onClearFilter={() => {
              setSelectedYear(null)
              setSelectedMonth(null)
              setMediaType('all')
              setSearch('')
            }}
          />
        )}
      </main>

      {activePlayerItem && activeAccount && activePlayerIndex !== null && (
        <PlayerModal
          accountId={activeAccount.id}
          item={activePlayerItem}
          hasPrev={activePlayerIndex > 0}
          hasNext={activePlayerIndex < items.length - 1}
          playbackRate={snapshot?.preferences.playbackRate ?? 1}
          onClose={() => setActivePlayerIndex(null)}
          onPrev={() => setActivePlayerIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
          onNext={() =>
            setActivePlayerIndex((i) => (i !== null && i + 1 < items.length ? i + 1 : i))
          }
          onPlaybackRateChange={(rate) => void window.dfc.updatePreferences({ playbackRate: rate })}
          onOpenInBrowser={(awemeId) => void window.dfc.openInBrowser(awemeId)}
        />
      )}

      {settingsOpen && snapshot && (
        <SettingsModal
          appVersion={snapshot.appVersion}
          preferences={snapshot.preferences}
          activeAccount={activeAccount}
          updateInfo={updateInfo}
          onClose={() => setSettingsOpen(false)}
          onUpdatePreferences={(patch) => void window.dfc.updatePreferences(patch)}
          onOpenLogin={() => void window.dfc.openLogin(activeAccount?.id)}
          onVerifyAccount={() => activeAccount && void window.dfc.verifyAccount(activeAccount.id)}
          onLogoutAccount={() => activeAccount && void window.dfc.logoutAccount(activeAccount.id)}
          onDeleteAccount={() => {
            if (!activeAccount) return
            void window.dfc.deleteAccount(activeAccount.id)
            setSettingsOpen(false)
          }}
          onResetHistoryCursor={() =>
            activeAccount && void window.dfc.resetHistoryCursor(activeAccount.id)
          }
          onExportWorks={async (format: ExportFormat) => {
            if (currentQuery) await window.dfc.exportWorks(currentQuery, format)
          }}
          onOpenDataDir={() => void window.dfc.openDataDir()}
          onExportDiagnostics={async () => {
            await window.dfc.exportDiagnostics()
          }}
          onCheckUpdates={async () => {
            const info = await window.dfc.checkForUpdates()
            setUpdateInfo(info)
          }}
          onOpenExternal={(url) => void window.dfc.openExternal(url)}
        />
      )}
    </div>
  )
}
