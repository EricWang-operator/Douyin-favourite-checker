import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeftRight, X } from 'lucide-react'
import type {
  AnalyticsSummary,
  AppSnapshot,
  AppView,
  AttentionKind,
  BatchActionState,
  CollectionFolder,
  ExportFormat,
  LibraryScope,
  MediaType,
  PublishedAnalyticsSummary,
  SortOrder,
  SyncSpeed,
  ThemePreference,
  TimeDimension,
  TimelineSummary,
  UpdateInfo,
  WorkListItem,
  WorksQuery
} from '../../shared/contracts'
import { AccountSwitcherModal } from './components/AccountSwitcherModal'
import { BatchActionBar } from './components/BatchActionBar'
import { EmptyState } from './components/EmptyState'
import { GitHubBadge } from './components/GitHubBadge'
import { PlayerModal } from './components/PlayerModal'
import { SettingsModal } from './components/SettingsModal'
import { Sidebar } from './components/Sidebar'
import { StatsView } from './components/StatsView'
import { SyncBanner } from './components/SyncBanner'
import { Toolbar } from './components/Toolbar'
import { VideoGrid } from './components/VideoGrid'
import { extractIpcErrorMessage } from './utils/format'

const EMPTY_TIMELINE: TimelineSummary = { totalCount: 0, unknownCount: 0, years: [] }
const PAGE_SIZE = 120

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null)
  const [activeView, setActiveView] = useState<AppView>('likes')
  const [dimension, setDimension] = useState<TimeDimension>('liked')
  const [timeline, setTimeline] = useState<TimelineSummary>(EMPTY_TIMELINE)
  const [collectionFolders, setCollectionFolders] = useState<CollectionFolder[]>([])
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)
  const [selectedYear, setSelectedYear] = useState<number | 'unknown' | null>(null)
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null)
  const [authorFilter, setAuthorFilter] = useState<string | null>(null)
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [mediaType, setMediaType] = useState<'all' | MediaType>('all')
  const [sort, setSort] = useState<SortOrder>('liked_desc')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [items, setItems] = useState<WorkListItem[]>([])
  const [totalMatching, setTotalMatching] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)

  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchState, setBatchState] = useState<BatchActionState | null>(null)

  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null)
  const [analyticsLoading, setAnalyticsLoading] = useState(false)
  const [publishedAnalytics, setPublishedAnalytics] = useState<PublishedAnalyticsSummary | null>(null)
  const [publishedAnalyticsLoading, setPublishedAnalyticsLoading] = useState(false)
  const [statsTab, setStatsTab] = useState<'library' | 'published'>('library')
  const [directPlayerItem, setDirectPlayerItem] = useState<WorkListItem | null>(null)

  const [attention, setAttention] = useState<AttentionKind | null>(null)
  const [authNotice, setAuthNotice] = useState<string | null>(null)
  const [syncRefreshTick, setSyncRefreshTick] = useState(0)
  const [activePlayerIndex, setActivePlayerIndex] = useState<number | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [accountSwitcherOpen, setAccountSwitcherOpen] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const [isDark, setIsDark] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  )

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const lastSyncRefreshRef = useRef(0)
  const wasSyncRunningRef = useRef(false)
  const lastSelectedIdRef = useRef<string | null>(null)
  const activeAccountIdRef = useRef<string | null>(null)
  const timelineReqIdRef = useRef(0)
  const foldersReqIdRef = useRef(0)
  const worksReqIdRef = useRef(0)
  const analyticsReqIdRef = useRef(0)
  const publishedAnalyticsReqIdRef = useRef(0)

  const activeScope: LibraryScope =
    activeView === 'collections' ? 'collections' : activeView === 'posts' ? 'posts' : 'likes'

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
      setIsDark(dark)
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

  useEffect(() => {
    activeAccountIdRef.current = snapshot?.activeAccountId ?? null
  }, [snapshot?.activeAccountId])

  const activeSyncState = useMemo(() => {
    if (!snapshot) return null
    if (activeScope === 'collections') return snapshot.collectionSyncState
    if (activeScope === 'posts') return snapshot.postSyncState
    return snapshot.syncState
  }, [snapshot, activeScope])

  const anySyncRunning = Boolean(
    snapshot?.syncState?.status === 'running' ||
      snapshot?.collectionSyncState?.status === 'running' ||
      snapshot?.postSyncState?.status === 'running'
  )
  const batchRunning = batchState?.status === 'running'

  const currentQuery = useMemo<WorksQuery | null>(() => {
    if (!activeAccount) return null
    return {
      accountId: activeAccount.id,
      scope: activeScope,
      folderId: activeScope === 'collections' ? selectedFolderId : null,
      dimension: activeScope === 'posts' ? 'published' : dimension,
      year: selectedYear,
      month: selectedMonth,
      mediaType,
      authorName: authorFilter,
      category: categoryFilter,
      search: debouncedSearch,
      sort,
      offset: 0,
      limit: PAGE_SIZE
    }
  }, [
    activeAccount,
    activeScope,
    selectedFolderId,
    dimension,
    selectedYear,
    selectedMonth,
    mediaType,
    authorFilter,
    categoryFilter,
    debouncedSearch,
    sort
  ])

  const refreshTimeline = useCallback(
    async (
      accountId: string,
      dim: TimeDimension,
      scope: LibraryScope,
      folderId: string | null
    ) => {
      const reqId = ++timelineReqIdRef.current
      const summary = await window.dfc.getTimeline(accountId, dim, scope, folderId)
      if (timelineReqIdRef.current !== reqId || activeAccountIdRef.current !== accountId) return
      setTimeline(summary)
    },
    []
  )

  const refreshFolders = useCallback(async (accountId: string) => {
    const reqId = ++foldersReqIdRef.current
    const folders = await window.dfc.getCollectionFolders(accountId)
    if (foldersReqIdRef.current !== reqId || activeAccountIdRef.current !== accountId) return
    setCollectionFolders(folders)
  }, [])

  const refreshAnalytics = useCallback(async (accountId: string, dim: TimeDimension) => {
    const reqId = ++analyticsReqIdRef.current
    setAnalyticsLoading(true)
    try {
      const summary = await window.dfc.getAnalytics(accountId, dim)
      if (analyticsReqIdRef.current !== reqId || activeAccountIdRef.current !== accountId) return
      setAnalytics(summary)
    } finally {
      if (analyticsReqIdRef.current === reqId) {
        setAnalyticsLoading(false)
      }
    }
  }, [])

  const refreshPublishedAnalytics = useCallback(async (accountId: string) => {
    const reqId = ++publishedAnalyticsReqIdRef.current
    setPublishedAnalyticsLoading(true)
    try {
      const summary = await window.dfc.getPublishedAnalytics(accountId)
      if (
        publishedAnalyticsReqIdRef.current !== reqId ||
        activeAccountIdRef.current !== accountId
      ) {
        return
      }
      setPublishedAnalytics(summary)
    } finally {
      if (publishedAnalyticsReqIdRef.current === reqId) {
        setPublishedAnalyticsLoading(false)
      }
    }
  }, [])

  const refreshFirstPage = useCallback(async (query: WorksQuery) => {
    const reqId = ++worksReqIdRef.current
    const res = await window.dfc.queryWorks({ ...query, offset: 0, limit: PAGE_SIZE })
    if (worksReqIdRef.current !== reqId || activeAccountIdRef.current !== query.accountId) return
    setItems(res.items)
    setTotalMatching(res.total)
  }, [])

  const loadMore = useCallback(async () => {
    if (!currentQuery || loadingMore || items.length >= totalMatching) return
    const reqId = ++worksReqIdRef.current
    setLoadingMore(true)
    try {
      const res = await window.dfc.queryWorks({
        ...currentQuery,
        offset: items.length,
        limit: PAGE_SIZE
      })
      if (worksReqIdRef.current !== reqId || activeAccountIdRef.current !== currentQuery.accountId) {
        return
      }
      setItems((prev) => [...prev, ...res.items])
      setTotalMatching(res.total)
    } finally {
      if (worksReqIdRef.current === reqId) {
        setLoadingMore(false)
      }
    }
  }, [currentQuery, loadingMore, items.length, totalMatching])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
    lastSelectedIdRef.current = null
  }, [])

  const resetAccountScopedUiState = useCallback(() => {
    timelineReqIdRef.current++
    foldersReqIdRef.current++
    worksReqIdRef.current++
    analyticsReqIdRef.current++
    publishedAnalyticsReqIdRef.current++
    wasSyncRunningRef.current = false
    setSelectedYear(null)
    setSelectedMonth(null)
    setSelectedFolderId(null)
    setAuthorFilter(null)
    setCategoryFilter(null)
    setMediaType('all')
    setSearch('')
    setDebouncedSearch('')
    setSelectionMode(false)
    clearSelection()
    setActivePlayerIndex(null)
    setDirectPlayerItem(null)
    setAttention(null)
    setAuthNotice(null)
    setBatchState(null)
    setTimeline(EMPTY_TIMELINE)
    setCollectionFolders([])
    setItems([])
    setTotalMatching(0)
    setAnalytics(null)
    setPublishedAnalytics(null)
  }, [clearSelection])

  const handleSelectAccount = useCallback(
    async (accountId: string) => {
      if (accountId === activeAccountIdRef.current) return
      await window.dfc.selectAccount(accountId)
      resetAccountScopedUiState()
    },
    [resetAccountScopedUiState]
  )

  const handleAddAndLoginAccount = useCallback(async () => {
    await window.dfc.createAccount({ openLogin: true, reuseEmpty: true })
    resetAccountScopedUiState()
  }, [resetAccountScopedUiState])

  const handleStopActiveTasks = useCallback(async () => {
    if (snapshot?.syncState?.status === 'running') {
      await window.dfc.stopSync(snapshot.syncState.accountId, 'likes')
    }
    if (snapshot?.collectionSyncState?.status === 'running') {
      await window.dfc.stopSync(snapshot.collectionSyncState.accountId, 'collections')
    }
    if (snapshot?.postSyncState?.status === 'running') {
      await window.dfc.stopSync(snapshot.postSyncState.accountId, 'posts')
    }
    if (batchState?.status === 'running') {
      await window.dfc.cancelBatchRemove()
    }
  }, [snapshot?.syncState, snapshot?.collectionSyncState, snapshot?.postSyncState, batchState?.status])

  const switchView = useCallback(
    (next: AppView) => {
      setActiveView(next)
      setSelectionMode(false)
      clearSelection()
      setActivePlayerIndex(null)
      setDirectPlayerItem(null)
      if (next === 'posts') {
        setSort((prev) => (prev === 'liked_desc' || prev === 'liked_asc' ? 'published_desc' : prev))
      } else if (next === 'likes' || next === 'collections') {
        setSort((prev) =>
          ['digg_desc', 'comment_desc', 'collect_desc', 'share_desc', 'play_desc', 'engagement_desc'].includes(
            prev
          )
            ? 'liked_desc'
            : prev
        )
      }
      if (next !== 'stats') {
        setSelectedYear(null)
        setSelectedMonth(null)
        setAuthorFilter(null)
        setCategoryFilter(null)
        if (next !== 'collections') setSelectedFolderId(null)
      }
    },
    [clearSelection]
  )

  // Initial snapshot & subscriptions
  useEffect(() => {
    let mounted = true
    void window.dfc.getSnapshot().then((snap) => {
      if (!mounted) return
      activeAccountIdRef.current = snap.activeAccountId
      setSnapshot(snap)
      setBatchState(snap.batchState)
      setDimension(snap.preferences.defaultDimension)
      if (snap.preferences.autoCheckUpdates) {
        void window.dfc.checkForUpdates().then((info) => {
          if (mounted) setUpdateInfo(info)
        })
      }
    })

    const unsubSnap = window.dfc.onSnapshot((snap) => {
      activeAccountIdRef.current = snap.activeAccountId
      setSnapshot(snap)
      setBatchState(snap.batchState)
      if (
        snap.syncState?.status !== 'running' &&
        snap.collectionSyncState?.status !== 'running' &&
        snap.postSyncState?.status !== 'running'
      ) {
        setSyncRefreshTick((t) => t + 1)
      }
    })

    const unsubSync = window.dfc.onSyncProgress((syncState) => {
      if (syncState.accountId !== activeAccountIdRef.current) return
      setSnapshot((prev) => {
        if (!prev || prev.activeAccountId !== syncState.accountId) return prev
        if (syncState.scope === 'collections') return { ...prev, collectionSyncState: syncState }
        if (syncState.scope === 'posts') return { ...prev, postSyncState: syncState }
        return { ...prev, syncState }
      })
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

    const unsubBatch = window.dfc.onBatchProgress((state) => {
      if (state.accountId !== activeAccountIdRef.current) return
      setBatchState(state)
      if (state.succeededIds.length > 0) {
        const removed = new Set(state.succeededIds)
        setSelectedIds((prev) => {
          let changed = false
          const next = new Set<string>()
          for (const id of prev) {
            if (removed.has(id)) changed = true
            else next.add(id)
          }
          return changed ? next : prev
        })
      }
      if (state.status !== 'running') {
        setSyncRefreshTick((t) => t + 1)
        if (state.status === 'completed' && state.failed === 0) {
          setSelectionMode(false)
          setSelectedIds(new Set())
        }
      } else if (state.succeeded > 0 && state.succeeded % 5 === 0) {
        setSyncRefreshTick((t) => t + 1)
      }
    })

    const unsubAttention = window.dfc.onAttention((ev) => {
      if (ev.accountId !== activeAccountIdRef.current) return
      setAttention(ev.kind)
    })

    const unsubAuthError = window.dfc.onAuthError((ev) => {
      if (ev.accountId !== activeAccountIdRef.current) return
      setAuthNotice(ev.message)
    })

    return () => {
      mounted = false
      unsubSnap()
      unsubSync()
      unsubBatch()
      unsubAttention()
      unsubAuthError()
    }
  }, [])

  // Handle menu commands
  useEffect(() => {
    return window.dfc.onMenuCommand((cmd) => {
      if (cmd === 'account:switch') {
        setAccountSwitcherOpen(true)
      } else if (cmd === 'account:add') {
        void handleAddAndLoginAccount().catch((err) => setAuthNotice(extractIpcErrorMessage(err)))
      } else if (cmd === 'view:focusSearch') {
        if (activeView === 'stats') switchView('likes')
        setTimeout(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        }, 30)
      } else if (cmd === 'app:openSettings') {
        setSettingsOpen(true)
      } else if (cmd === 'view:toggleTheme') {
        const nextTheme: ThemePreference = isDark ? 'light' : 'dark'
        void window.dfc.updatePreferences({ theme: nextTheme })
      } else if (cmd === 'nav:likes') {
        switchView('likes')
      } else if (cmd === 'nav:collections') {
        switchView('collections')
      } else if (cmd === 'nav:posts') {
        switchView('posts')
      } else if (cmd === 'nav:stats') {
        switchView('stats')
      } else if (cmd === 'sync:head' && activeAccount) {
        void window.dfc.startSync(activeAccount.id, 'head', 'likes')
      } else if (cmd === 'sync:history' && activeAccount) {
        void window.dfc.startSync(activeAccount.id, 'history', 'likes')
      } else if (cmd === 'sync:collectionsHead' && activeAccount) {
        switchView('collections')
        void window.dfc.startSync(activeAccount.id, 'head', 'collections')
      } else if (cmd === 'sync:collectionsHistory' && activeAccount) {
        switchView('collections')
        void window.dfc.startSync(activeAccount.id, 'history', 'collections')
      } else if (cmd === 'sync:postsHead' && activeAccount) {
        switchView('posts')
        void window.dfc.startSync(activeAccount.id, 'head', 'posts')
      } else if (cmd === 'sync:postsHistory' && activeAccount) {
        switchView('posts')
        void window.dfc.startSync(activeAccount.id, 'history', 'posts')
      } else if (cmd === 'export:works' && currentQuery) {
        void window.dfc.exportWorks(currentQuery, 'json')
      } else if (cmd === 'app:checkUpdates') {
        setSettingsOpen(true)
        void window.dfc.checkForUpdates().then(setUpdateInfo)
      }
    })
  }, [snapshot, activeAccount, currentQuery, activeView, switchView, isDark, handleAddAndLoginAccount])

  // Refresh folders whenever account or sync tick changes
  useEffect(() => {
    if (!activeAccount) {
      setCollectionFolders([])
      return
    }
    void refreshFolders(activeAccount.id)
  }, [activeAccount?.id, syncRefreshTick, refreshFolders])

  // Refresh timeline whenever account, scope, folder, dimension, or sync tick changes
  useEffect(() => {
    if (!activeAccount) {
      setTimeline(EMPTY_TIMELINE)
      setItems([])
      setTotalMatching(0)
      return
    }
    if (activeView === 'stats') return
    void refreshTimeline(
      activeAccount.id,
      activeScope === 'posts' ? 'published' : dimension,
      activeScope,
      activeScope === 'collections' ? selectedFolderId : null
    )
  }, [
    activeAccount?.id,
    activeView,
    activeScope,
    selectedFolderId,
    dimension,
    syncRefreshTick,
    refreshTimeline
  ])

  // Refresh works grid
  useEffect(() => {
    if (!currentQuery || activeView === 'stats') return
    void refreshFirstPage(currentQuery)
  }, [currentQuery, activeView, syncRefreshTick, refreshFirstPage])

  // Refresh analytics when stats view is active
  useEffect(() => {
    if (!activeAccount) {
      setAnalytics(null)
      setPublishedAnalytics(null)
      return
    }
    if (activeView !== 'stats') return
    if (statsTab === 'published') {
      void refreshPublishedAnalytics(activeAccount.id)
    } else {
      void refreshAnalytics(activeAccount.id, dimension)
    }
  }, [
    activeAccount?.id,
    activeView,
    statsTab,
    dimension,
    syncRefreshTick,
    refreshAnalytics,
    refreshPublishedAnalytics
  ])

  const selectedFolder = useMemo(
    () => collectionFolders.find((f) => f.folderId === selectedFolderId) ?? null,
    [collectionFolders, selectedFolderId]
  )

  const heading = useMemo(() => {
    const scopeLabel =
      activeScope === 'collections' ? '收藏' : activeScope === 'posts' ? '发布' : '点赞'
    const dimLabel =
      activeScope === 'posts' || dimension === 'published' ? '发布' : scopeLabel
    const folderPrefix =
      activeScope === 'collections' && selectedFolder ? `${selectedFolder.name} · ` : ''

    if (selectedYear === 'unknown') return `${folderPrefix}未知时间 · ${dimLabel}`
    if (typeof selectedYear === 'number') {
      return selectedMonth
        ? `${folderPrefix}${selectedYear} 年 ${selectedMonth} 月${dimLabel}`
        : `${folderPrefix}${selectedYear} 年${dimLabel}`
    }
    return selectedFolder ? `收藏夹：${selectedFolder.name}` : `全部${scopeLabel}`
  }, [activeScope, selectedFolder, dimension, selectedYear, selectedMonth])

  const handleToggleSelect = useCallback(
    (awemeId: string, shiftKey: boolean) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        if (shiftKey && lastSelectedIdRef.current) {
          const anchorIdx = items.findIndex((i) => i.awemeId === lastSelectedIdRef.current)
          const targetIdx = items.findIndex((i) => i.awemeId === awemeId)
          if (anchorIdx >= 0 && targetIdx >= 0) {
            const [start, end] = anchorIdx < targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx]
            const shouldSelect = !prev.has(awemeId)
            for (let i = start; i <= end; i++) {
              const id = items[i]?.awemeId
              if (!id) continue
              if (shouldSelect) next.add(id)
              else next.delete(id)
            }
            lastSelectedIdRef.current = awemeId
            return next
          }
        }
        if (next.has(awemeId)) next.delete(awemeId)
        else next.add(awemeId)
        lastSelectedIdRef.current = awemeId
        return next
      })
    },
    [items]
  )

  const handleStartBatchRemove = useCallback(
    async (ids: string[]) => {
      if (!activeAccount || ids.length === 0) return
      try {
        const state = await window.dfc.startBatchRemove({
          accountId: activeAccount.id,
          scope: activeScope,
          awemeIds: ids
        })
        setBatchState(state)
      } catch (err) {
        setBatchState({
          accountId: activeAccount.id,
          scope: activeScope,
          status: 'error',
          total: ids.length,
          processed: 0,
          succeeded: 0,
          failed: ids.length,
          currentAwemeId: null,
          succeededIds: [],
          failedItems: [],
          message: err instanceof Error ? err.message : '启动批量操作失败',
          errorCode: null,
          attentionRequired: null
        })
      }
    },
    [activeAccount, activeScope]
  )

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

  const handleRefreshAllPosts = useCallback(async () => {
    if (!activeAccount) return
    await window.dfc.resetHistoryCursor(activeAccount.id, 'posts')
    await window.dfc.startSync(activeAccount.id, 'history', 'posts')
  }, [activeAccount])

  const handlePlayPublishedPost = useCallback(
    (awemeId: string) => {
      const post = publishedAnalytics?.posts.find((p) => p.awemeId === awemeId)
      if (!post) return
      setDirectPlayerItem({
        awemeId: post.awemeId,
        title: post.title,
        authorName: activeAccount?.nickname ?? '我',
        authorAvatarUrl: activeAccount?.avatarUrl ?? null,
        publishedAt: post.publishedAt,
        durationMs: post.durationMs,
        mediaType: post.mediaType,
        isLive: post.isLive,
        coverUrl: post.coverUrl,
        localCoverUrl: post.localCoverUrl,
        status: 'ok',
        approxLikedAt: post.publishedAt,
        likedAtSource: 'published_fallback',
        generation: 0,
        position: 0,
        category: post.category,
        diggCount: post.diggCount,
        commentCount: post.commentCount,
        collectCount: post.collectCount,
        shareCount: post.shareCount,
        playCount: post.playCount,
        downloadCount: 0,
        metricsUpdatedAt: publishedAnalytics?.totals.lastMetricsUpdatedAt ?? null,
        isTop: post.isTop,
        privateStatus: post.privateStatus
      })
    },
    [publishedAnalytics, activeAccount]
  )

  const activePlayerItem =
    activePlayerIndex !== null && activePlayerIndex >= 0 && activePlayerIndex < items.length
      ? items[activePlayerIndex]
      : null

  const hasAnyFilter = Boolean(
    selectedYear !== null ||
      selectedFolderId !== null ||
      mediaType !== 'all' ||
      authorFilter !== null ||
      categoryFilter !== null ||
      debouncedSearch
  )

  return (
    <div className="flex h-full w-full overflow-hidden relative">
      <Sidebar
        accounts={snapshot?.accounts ?? []}
        activeAccount={activeAccount}
        activeView={activeView}
        likesTotalCount={snapshot?.syncState?.totalItems ?? 0}
        collectionsTotalCount={snapshot?.collectionSyncState?.totalItems ?? 0}
        postsTotalCount={snapshot?.postSyncState?.totalItems ?? 0}
        collectionFolders={collectionFolders}
        selectedFolderId={selectedFolderId}
        dimension={dimension}
        timeline={timeline}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        isDark={isDark}
        updateInfo={updateInfo}
        busy={anySyncRunning || batchRunning}
        onSelectAccount={(id) => {
          void handleSelectAccount(id).catch((err) => setAuthNotice(extractIpcErrorMessage(err)))
        }}
        onOpenAccountSwitcher={() => setAccountSwitcherOpen(true)}
        onAddAndLoginAccount={() => {
          void handleAddAndLoginAccount().catch((err) =>
            setAuthNotice(extractIpcErrorMessage(err))
          )
        }}
        onOpenLogin={() => void window.dfc.openLogin(activeAccount?.id)}
        onChangeView={switchView}
        onSelectFolder={(folderId) => {
          setSelectedFolderId(folderId)
          setSelectedYear(null)
          setSelectedMonth(null)
          clearSelection()
        }}
        onChangeDimension={(dim) => {
          setDimension(dim)
          setSelectedYear(null)
          setSelectedMonth(null)
          setSort(dim === 'liked' ? 'liked_desc' : 'published_desc')
        }}
        onSelectPeriod={(yr, mo) => {
          setSelectedYear(yr)
          setSelectedMonth(mo)
          clearSelection()
        }}
        onChangeTheme={(theme) => void window.dfc.updatePreferences({ theme })}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenUpdateUrl={(url) => void window.dfc.openExternal(url)}
      />

      <main className="flex-1 flex flex-col min-w-0 bg-white dark:bg-zinc-950 relative">
        {authNotice && (
          <div className="shrink-0 px-4 py-2 border-b border-amber-500/25 bg-amber-500/12 text-amber-800 dark:text-amber-200 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="truncate" title={authNotice}>
                {authNotice}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {authNotice.includes('切换账号') && (
                <button
                  type="button"
                  onClick={() => setAccountSwitcherOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 text-white font-medium hover:bg-amber-600 transition"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  <span>切换账号</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setAuthNotice(null)}
                aria-label="关闭提示"
                className="p-1 rounded hover:bg-amber-500/15 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {activeView === 'stats' ? (
          <StatsView
            activeTab={statsTab}
            onChangeTab={setStatsTab}
            analytics={analytics}
            publishedAnalytics={publishedAnalytics}
            loading={analyticsLoading}
            publishedLoading={publishedAnalyticsLoading}
            dimension={dimension}
            hasAccount={Boolean(activeAccount)}
            onChangeDimension={setDimension}
            onRefresh={() => activeAccount && void refreshAnalytics(activeAccount.id, dimension)}
            onRefreshPublished={() =>
              activeAccount && void refreshPublishedAnalytics(activeAccount.id)
            }
            onDrillDownAuthor={(author, scope) => {
              switchView(scope)
              setAuthorFilter(author)
            }}
            onDrillDownYear={(yr, scope) => {
              switchView(scope)
              setSelectedYear(yr)
            }}
            onDrillDownCategory={(cat, scope) => {
              switchView(scope)
              setCategoryFilter(cat)
            }}
            onPlayPublishedPost={handlePlayPublishedPost}
            onDrillDownPublishedPeriod={(yr, mo) => {
              switchView('posts')
              setSelectedYear(yr)
              setSelectedMonth(mo)
            }}
            onDrillDownPublishedCategory={(cat) => {
              switchView('posts')
              setCategoryFilter(cat)
            }}
            onStartSyncPosts={() => {
              switchView('posts')
              if (activeAccount) {
                void window.dfc.startSync(activeAccount.id, 'history', 'posts')
              }
            }}
            onGoToSync={(scope) => switchView(scope)}
          />
        ) : (
          <>
            <Toolbar
              scope={activeScope}
              heading={heading}
              totalMatching={totalMatching}
              search={search}
              searchInputRef={searchInputRef}
              authorFilter={authorFilter}
              categoryFilter={categoryFilter}
              mediaType={mediaType}
              sort={sort}
              dimension={dimension}
              syncSpeed={snapshot?.preferences.syncSpeed ?? 'fast'}
              syncState={activeSyncState}
              anySyncRunning={anySyncRunning}
              batchRunning={batchRunning}
              selectionMode={selectionMode}
              hasAccount={Boolean(activeAccount)}
              onSearchChange={setSearch}
              onClearAuthorFilter={() => setAuthorFilter(null)}
              onClearCategoryFilter={() => setCategoryFilter(null)}
              onMediaTypeChange={setMediaType}
              onSortChange={setSort}
              onSyncSpeedChange={(speed: SyncSpeed) =>
                void window.dfc.updatePreferences({ syncSpeed: speed })
              }
              onToggleSelectionMode={() => {
                setSelectionMode((v) => {
                  if (v) clearSelection()
                  return !v
                })
              }}
              onRandomPick={() => void handleRandomPick()}
              onStartHeadSync={() =>
                activeAccount && void window.dfc.startSync(activeAccount.id, 'head', activeScope)
              }
              onStartHistorySync={() =>
                activeAccount && void window.dfc.startSync(activeAccount.id, 'history', activeScope)
              }
              onPauseSync={() => void window.dfc.pauseSync(activeAccount?.id, activeScope)}
              onOpenPublishedStats={() => {
                setStatsTab('published')
                switchView('stats')
              }}
              onRefreshAllPosts={() => void handleRefreshAllPosts()}
            />

            <SyncBanner
              syncState={activeSyncState}
              attention={attention}
              onOpenDouyinWindow={() => void window.dfc.openLogin(activeAccount?.id)}
              onResumeHistory={() =>
                activeAccount && void window.dfc.startSync(activeAccount.id, 'history', activeScope)
              }
              onStopSync={() => void window.dfc.stopSync(activeAccount?.id, activeScope)}
            />

            <BatchActionBar
              scope={activeScope}
              selectionMode={selectionMode}
              selectedCount={selectedIds.size}
              loadedCount={items.length}
              batchState={batchState}
              onSelectAllLoaded={() => setSelectedIds(new Set(items.map((i) => i.awemeId)))}
              onClearSelection={clearSelection}
              onExitSelectionMode={() => {
                setSelectionMode(false)
                clearSelection()
              }}
              onConfirmBatchRemove={() => void handleStartBatchRemove([...selectedIds])}
              onCancelBatch={() => void window.dfc.cancelBatchRemove()}
              onRetryFailed={(failedIds) => void handleStartBatchRemove(failedIds)}
              onDismissBatchState={() => setBatchState(null)}
              onOpenDouyinWindow={() => void window.dfc.openLogin(activeAccount?.id)}
            />

            {items.length > 0 ? (
              <VideoGrid
                scope={activeScope}
                items={items}
                dimension={activeScope === 'posts' ? 'published' : dimension}
                hasMore={items.length < totalMatching}
                loadingMore={loadingMore}
                selectionMode={selectionMode}
                selectedIds={selectedIds}
                onLoadMore={() => void loadMore()}
                onSelectWork={(item) => {
                  const idx = items.findIndex((i) => i.awemeId === item.awemeId)
                  if (idx >= 0) setActivePlayerIndex(idx)
                }}
                onToggleSelect={handleToggleSelect}
                onOpenInBrowser={(awemeId) => void window.dfc.openInBrowser(awemeId)}
              />
            ) : (
              <EmptyState
                activeAccount={activeAccount}
                accountsCount={snapshot?.accounts.length ?? 0}
                scope={activeScope}
                hasFilter={hasAnyFilter}
                onOpenLogin={() => void window.dfc.openLogin(activeAccount?.id)}
                onOpenAccountSwitcher={() => setAccountSwitcherOpen(true)}
                onStartHistorySync={() =>
                  activeAccount &&
                  void window.dfc.startSync(activeAccount.id, 'history', activeScope)
                }
                onClearFilter={() => {
                  setSelectedYear(null)
                  setSelectedMonth(null)
                  setSelectedFolderId(null)
                  setAuthorFilter(null)
                  setCategoryFilter(null)
                  setMediaType('all')
                  setSearch('')
                }}
              />
            )}
          </>
        )}

        <GitHubBadge onOpenExternal={(url) => void window.dfc.openExternal(url)} />
      </main>

      {activePlayerItem && activeAccount && activePlayerIndex !== null && (
        <PlayerModal
          accountId={activeAccount.id}
          scope={activeScope}
          item={activePlayerItem}
          hasPrev={activePlayerIndex > 0}
          hasNext={activePlayerIndex < items.length - 1}
          playbackRate={snapshot?.preferences.playbackRate ?? 1}
          batchBusy={batchRunning || anySyncRunning}
          onClose={() => setActivePlayerIndex(null)}
          onPrev={() => setActivePlayerIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
          onNext={() =>
            setActivePlayerIndex((i) => (i !== null && i + 1 < items.length ? i + 1 : i))
          }
          onPlaybackRateChange={(rate) => void window.dfc.updatePreferences({ playbackRate: rate })}
          onOpenInBrowser={(awemeId) => void window.dfc.openInBrowser(awemeId)}
          onRemoveSingle={(awemeId) => {
            setActivePlayerIndex(null)
            void handleStartBatchRemove([awemeId])
          }}
        />
      )}

      {directPlayerItem && activeAccount && (
        <PlayerModal
          accountId={activeAccount.id}
          scope="posts"
          item={directPlayerItem}
          hasPrev={false}
          hasNext={false}
          playbackRate={snapshot?.preferences.playbackRate ?? 1}
          batchBusy={batchRunning || anySyncRunning}
          onClose={() => setDirectPlayerItem(null)}
          onPrev={() => {}}
          onNext={() => {}}
          onPlaybackRateChange={(rate) => void window.dfc.updatePreferences({ playbackRate: rate })}
          onOpenInBrowser={(awemeId) => void window.dfc.openInBrowser(awemeId)}
          onRemoveSingle={() => {}}
        />
      )}

      {settingsOpen && snapshot && (
        <SettingsModal
          appVersion={snapshot.appVersion}
          preferences={snapshot.preferences}
          activeAccount={activeAccount}
          updateInfo={updateInfo}
          busy={anySyncRunning || batchRunning}
          onClose={() => setSettingsOpen(false)}
          onOpenAccountSwitcher={() => setAccountSwitcherOpen(true)}
          onUpdatePreferences={(patch) => void window.dfc.updatePreferences(patch)}
          onOpenLogin={() => void window.dfc.openLogin(activeAccount?.id)}
          onVerifyAccount={async () => {
            if (activeAccount) await window.dfc.verifyAccount(activeAccount.id)
          }}
          onLogoutAccount={async () => {
            if (activeAccount) await window.dfc.logoutAccount(activeAccount.id)
          }}
          onDeleteAccount={async () => {
            if (!activeAccount) return
            await window.dfc.deleteAccount(activeAccount.id)
            resetAccountScopedUiState()
            setSettingsOpen(false)
          }}
          onResetHistoryCursor={async (scope) => {
            if (activeAccount) await window.dfc.resetHistoryCursor(activeAccount.id, scope)
          }}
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

      {accountSwitcherOpen && snapshot && (
        <AccountSwitcherModal
          accounts={snapshot.accounts}
          activeAccountId={snapshot.activeAccountId}
          busy={anySyncRunning || batchRunning}
          initialError={authNotice}
          onClose={() => setAccountSwitcherOpen(false)}
          onSelectAccount={handleSelectAccount}
          onAddAndLoginAccount={handleAddAndLoginAccount}
          onOpenLogin={async (accountId) => {
            if (accountId !== activeAccountIdRef.current) {
              await handleSelectAccount(accountId)
            }
            await window.dfc.openLogin(accountId)
          }}
          onLogoutAccount={async (accountId) => {
            await window.dfc.logoutAccount(accountId)
          }}
          onDeleteAccount={async (accountId) => {
            const isDeletingActive = accountId === activeAccountIdRef.current
            await window.dfc.deleteAccount(accountId)
            if (isDeletingActive) {
              resetAccountScopedUiState()
            }
          }}
          onStopActiveTasks={handleStopActiveTasks}
        />
      )}
    </div>
  )
}
