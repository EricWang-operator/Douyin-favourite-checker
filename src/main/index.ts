import { app, BrowserWindow, ipcMain, nativeTheme, protocol, shell } from 'electron'
import { join } from 'node:path'
import { IPC } from '../shared/channels'
import type {
  AppSnapshot,
  BatchActionState,
  BatchRemoveRequest,
  ExportFormat,
  LibraryScope,
  MenuCommand,
  Preferences,
  SyncMode,
  SyncSpeed,
  SyncState,
  TimeDimension,
  WorksQuery
} from '../shared/contracts'
import { AppError } from '../shared/errors'
import { exportDiagnosticsFile, logEvent } from './diagnostics'
import { DouyinEngine } from './douyin/engine'
import { buildAppMenu } from './menu'
import { resolveAppPaths } from './paths'
import { AuthService } from './services/auth-service'
import { BatchActionService } from './services/batch-action-service'
import { saveWorksExport } from './services/export-service'
import { MediaService } from './services/media-service'
import { SyncService } from './services/sync-service'
import { StorageClient } from './storage/client'
import { checkForUpdates, GITHUB_REPO } from './updater'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'dfc-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
])

const isSmokeTest = process.argv.includes('--smoke-test')
const hasSingleInstanceLock = isSmokeTest ? true : app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null
let storage: StorageClient | null = null
let engine: DouyinEngine | null = null
let authService: AuthService | null = null
let syncService: SyncService | null = null
let batchActionService: BatchActionService | null = null
let mediaService: MediaService | null = null
let activeAccountId: string | null = null
let latestLikesSyncState: SyncState | null = null
let latestCollectionSyncState: SyncState | null = null
let latestBatchState: BatchActionState | null = null
let currentSyncSpeed: SyncSpeed = 'fast'
let quitting = false

function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

async function buildSnapshot(): Promise<AppSnapshot> {
  if (!storage) {
    throw new AppError('STORAGE_ERROR', '存储服务尚未就绪')
  }
  const accounts = await storage.call('listAccounts')
  if (!activeAccountId || !accounts.some((a) => a.id === activeAccountId)) {
    activeAccountId = accounts[0]?.id ?? null
  }
  const syncState = activeAccountId
    ? latestLikesSyncState && latestLikesSyncState.accountId === activeAccountId
      ? latestLikesSyncState
      : await storage.call('getSyncState', activeAccountId, 'likes')
    : null
  const collectionSyncState = activeAccountId
    ? latestCollectionSyncState && latestCollectionSyncState.accountId === activeAccountId
      ? latestCollectionSyncState
      : await storage.call('getSyncState', activeAccountId, 'collections')
    : null
  const batchState =
    activeAccountId && latestBatchState && latestBatchState.accountId === activeAccountId
      ? latestBatchState
      : null
  const preferences = await storage.call('getPreferences')

  return {
    accounts,
    activeAccountId,
    syncState,
    collectionSyncState,
    batchState,
    preferences,
    engineStatus: engine?.getStatus() ?? 'stopped',
    appVersion: app.getVersion()
  }
}

async function broadcastSnapshot(): Promise<void> {
  try {
    const snapshot = await buildSnapshot()
    sendToRenderer(IPC.EVENT_SNAPSHOT, snapshot)
  } catch (error) {
    logEvent(
      'error',
      'main',
      `Failed to broadcast snapshot: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

function createMainWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 940,
    minHeight: 620,
    show: !isSmokeTest,
    title: 'Douyin Favourite Checker',
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 16, y: 16 },
          vibrancy: 'sidebar' as const,
          visualEffectState: 'followWindow' as const,
          backgroundColor: '#00000000'
        }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

function isSafeDouyinWorkUrl(urlStr: string): boolean {
  try {
    const url = new URL(urlStr)
    return (
      url.protocol === 'https:' &&
      url.hostname === 'www.douyin.com' &&
      /^\/video\/\d{1,30}$/.test(url.pathname)
    )
  } catch {
    return false
  }
}

function isSafeGithubUrl(urlStr: string): boolean {
  try {
    const url = new URL(urlStr)
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.pathname.startsWith(`/${GITHUB_REPO}`)
    )
  } catch {
    return false
  }
}

function normalizeScope(scope?: LibraryScope): LibraryScope {
  return scope === 'collections' ? 'collections' : 'likes'
}

function registerIpcHandlers(dataRoot: string): void {
  ipcMain.handle(IPC.APP_GET_SNAPSHOT, () => buildSnapshot())

  ipcMain.handle(IPC.ACCOUNT_CREATE, async () => {
    const account = await storage!.call('createAccount')
    activeAccountId = account.id
    latestLikesSyncState = await storage!.call('getSyncState', account.id, 'likes')
    latestCollectionSyncState = await storage!.call('getSyncState', account.id, 'collections')
    await broadcastSnapshot()
    return account
  })

  ipcMain.handle(IPC.ACCOUNT_SELECT, async (_e, accountId: string) => {
    const acc = await storage!.call('getAccount', accountId)
    if (!acc) throw new AppError('STORAGE_ERROR', '账号不存在')
    activeAccountId = acc.id
    latestLikesSyncState = await storage!.call('getSyncState', acc.id, 'likes')
    latestCollectionSyncState = await storage!.call('getSyncState', acc.id, 'collections')
    await broadcastSnapshot()
    return buildSnapshot()
  })

  ipcMain.handle(IPC.ACCOUNT_OPEN_LOGIN, async (_e, accountId?: string) => {
    let targetId = accountId || activeAccountId
    if (!targetId) {
      const created = await storage!.call('createAccount')
      targetId = created.id
      activeAccountId = created.id
      await broadcastSnapshot()
    }
    await authService!.openLoginWindow(targetId)
    return true
  })

  ipcMain.handle(IPC.ACCOUNT_VERIFY, async (_e, accountId: string) => {
    const acc = await authService!.verifyAccount(accountId)
    await broadcastSnapshot()
    return acc
  })

  ipcMain.handle(IPC.ACCOUNT_LOGOUT, async (_e, accountId: string) => {
    await authService!.logoutAccount(accountId)
    await broadcastSnapshot()
    return true
  })

  ipcMain.handle(IPC.ACCOUNT_DELETE, async (_e, accountId: string) => {
    if (syncService?.isRunning() && syncService.getActiveAccountId() === accountId) {
      await syncService.stop(accountId)
    }
    if (batchActionService?.isRunning() && batchActionService.getState()?.accountId === accountId) {
      await batchActionService.cancel()
    }
    const orphaned = await authService!.deleteAccount(accountId)
    mediaService?.removeCoverFiles(orphaned)
    if (activeAccountId === accountId) {
      activeAccountId = null
      latestLikesSyncState = null
      latestCollectionSyncState = null
      latestBatchState = null
    }
    await broadcastSnapshot()
    return true
  })

  ipcMain.handle(
    IPC.SYNC_START,
    async (_e, accountId: string, mode: SyncMode, scope?: LibraryScope) => {
      const state = await syncService!.start(accountId, mode, normalizeScope(scope))
      await broadcastSnapshot()
      return state
    }
  )

  ipcMain.handle(IPC.SYNC_PAUSE, async (_e, accountId?: string, scope?: LibraryScope) => {
    const state = await syncService!.pause(accountId, scope ? normalizeScope(scope) : undefined)
    await broadcastSnapshot()
    return state
  })

  ipcMain.handle(IPC.SYNC_STOP, async (_e, accountId?: string, scope?: LibraryScope) => {
    const state = await syncService!.stop(accountId, scope ? normalizeScope(scope) : undefined)
    await broadcastSnapshot()
    return state
  })

  ipcMain.handle(IPC.SYNC_RESET_HISTORY, async (_e, accountId: string, scope?: LibraryScope) => {
    if (syncService?.isRunning() || batchActionService?.isRunning()) {
      throw new AppError('BUSY', '请先停止当前同步或批量任务后再重置断点')
    }
    const safeScope = normalizeScope(scope)
    const state = await storage!.call('resetHistoryCursor', accountId, safeScope)
    if (safeScope === 'collections') {
      latestCollectionSyncState = state
    } else {
      latestLikesSyncState = state
    }
    await broadcastSnapshot()
    return state
  })

  ipcMain.handle(IPC.BATCH_REMOVE_START, async (_e, req: BatchRemoveRequest) => {
    const state = await batchActionService!.startRemove({
      accountId: req.accountId,
      scope: normalizeScope(req.scope),
      awemeIds: Array.isArray(req.awemeIds) ? req.awemeIds : []
    })
    await broadcastSnapshot()
    return state
  })

  ipcMain.handle(IPC.BATCH_REMOVE_CANCEL, async () => {
    const state = await batchActionService!.cancel()
    await broadcastSnapshot()
    return state
  })

  ipcMain.handle(
    IPC.LIBRARY_TIMELINE,
    (_e, accountId: string, dimension: TimeDimension, scope?: LibraryScope, folderId?: string | null) =>
      storage!.call('getTimelineSummary', accountId, dimension, normalizeScope(scope), folderId ?? null)
  )

  ipcMain.handle(IPC.LIBRARY_FOLDERS, (_e, accountId: string) =>
    storage!.call('listCollectionFolders', accountId)
  )

  ipcMain.handle(IPC.LIBRARY_QUERY, (_e, query: WorksQuery) => storage!.call('queryWorks', query))

  ipcMain.handle(IPC.LIBRARY_RANDOM, (_e, query: WorksQuery) => storage!.call('getRandomWork', query))

  ipcMain.handle(IPC.ANALYTICS_SUMMARY, (_e, accountId: string, dimension: TimeDimension) =>
    storage!.call('getAnalytics', accountId, dimension)
  )

  ipcMain.handle(IPC.MEDIA_RESOLVE, (_e, accountId: string, awemeId: string) =>
    mediaService!.resolvePlaybackMedia(accountId, awemeId)
  )

  ipcMain.handle(IPC.MEDIA_OPEN_IN_BROWSER, async (_e, awemeId: string) => {
    if (!/^\d{1,30}$/.test(awemeId)) {
      throw new AppError('INVALID_RESPONSE', '无效的作品 ID')
    }
    const url = `https://www.douyin.com/video/${awemeId}`
    if (!isSafeDouyinWorkUrl(url)) return false
    await shell.openExternal(url)
    return true
  })

  ipcMain.handle(IPC.EXPORT_WORKS, async (_e, query: WorksQuery, format: ExportFormat) => {
    const works = await storage!.call('exportWorks', query)
    return saveWorksExport(mainWindow, works, format, normalizeScope(query.scope))
  })

  ipcMain.handle(IPC.DIAGNOSTICS_EXPORT, async () => {
    const stats = await storage!.call('getStats')
    return exportDiagnosticsFile(mainWindow, stats)
  })

  ipcMain.handle(IPC.SYSTEM_OPEN_DATA_DIR, async () => {
    await shell.openPath(dataRoot)
    return dataRoot
  })

  ipcMain.handle(IPC.SYSTEM_OPEN_EXTERNAL, async (_e, url: string) => {
    if (isSafeGithubUrl(url) || isSafeDouyinWorkUrl(url)) {
      await shell.openExternal(url)
      return true
    }
    return false
  })

  ipcMain.handle(IPC.PREFERENCES_UPDATE, async (_e, patch: Partial<Preferences>) => {
    const updated = await storage!.call('updatePreferences', patch)
    currentSyncSpeed = updated.syncSpeed
    nativeTheme.themeSource = updated.theme
    await broadcastSnapshot()
    return updated
  })

  ipcMain.handle(IPC.UPDATER_CHECK, () => checkForUpdates(app.getVersion()))
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(async () => {
  const paths = resolveAppPaths()
  storage = new StorageClient(paths.dbPath)

  engine = new DouyinEngine(
    () => {
      void broadcastSnapshot()
    },
    (event) => {
      if (event.type === 'auth-cookie-changed') {
        void authService?.handleAuthCookieChanged(event.accountId)
      } else if (event.type === 'required' && event.kind) {
        sendToRenderer(IPC.EVENT_ATTENTION, {
          accountId: event.accountId,
          kind: event.kind
        })
      }
    },
    () => mainWindow
  )

  authService = new AuthService(storage, engine, () => {
    void broadcastSnapshot()
  })

  mediaService = new MediaService(paths.dataRoot, storage, engine)
  mediaService.registerProtocolsAndHeaders()

  const initialPrefs = await storage.call('getPreferences')
  currentSyncSpeed = initialPrefs.syncSpeed
  nativeTheme.themeSource = initialPrefs.theme

  syncService = new SyncService({
    db: storage,
    engine,
    getSpeed: () => currentSyncSpeed,
    isExternalBusy: () => batchActionService?.isRunning() ?? false,
    onRunningChanged: (running) => {
      mediaService?.setPaused(running || (batchActionService?.isRunning() ?? false))
    },
    onStateChanged: (state) => {
      if (state.scope === 'collections') {
        latestCollectionSyncState = state
      } else {
        latestLikesSyncState = state
      }
      sendToRenderer(IPC.EVENT_SYNC_PROGRESS, state)
    },
    onCoversQueued: () => {
      mediaService?.enqueueCoverDownloads()
    }
  })

  batchActionService = new BatchActionService({
    db: storage,
    engine,
    isExternalBusy: () => syncService?.isRunning() ?? false,
    onRunningChanged: (running) => {
      mediaService?.setPaused(running || (syncService?.isRunning() ?? false))
    },
    onCoversRemoved: (files) => {
      mediaService?.removeCoverFiles(files)
    },
    onStateChanged: (state) => {
      latestBatchState = state
      sendToRenderer(IPC.EVENT_BATCH_PROGRESS, state)
      if (state.status !== 'running') {
        void (async () => {
          if (activeAccountId) {
            latestLikesSyncState = await storage!.call('getSyncState', activeAccountId, 'likes')
            latestCollectionSyncState = await storage!.call(
              'getSyncState',
              activeAccountId,
              'collections'
            )
          }
          await broadcastSnapshot()
        })()
      }
    }
  })

  registerIpcHandlers(paths.dataRoot)

  buildAppMenu({
    getMainWindow: () => mainWindow,
    sendCommand: (cmd: MenuCommand) => sendToRenderer(IPC.EVENT_MENU_COMMAND, cmd),
    onOpenDataDir: () => {
      void shell.openPath(paths.dataRoot)
    },
    onExportDiagnostics: () => {
      void storage!.call('getStats').then((stats) => exportDiagnosticsFile(mainWindow, stats))
    }
  })

  mainWindow = createMainWindow()

  if (isSmokeTest) {
    try {
      const snap = await buildSnapshot()
      console.log(
        JSON.stringify({
          smokeTest: 'ok',
          accounts: snap.accounts.length,
          appVersion: snap.appVersion
        })
      )
      mainWindow.destroy()
      engine.release(false)
      mediaService.stop()
      await storage.close()
      app.exit(0)
    } catch (error) {
      console.error('Smoke test failed:', error)
      app.exit(1)
    }
    return
  }

  mediaService.enqueueCoverDownloads()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', (event) => {
  if (quitting) return
  quitting = true
  event.preventDefault()
  void (async () => {
    try {
      mediaService?.stop()
      if (batchActionService?.isRunning()) {
        await batchActionService.cancel()
      }
      if (syncService?.isRunning()) {
        await syncService.pause()
      }
      engine?.release(false)
      await storage?.close()
    } catch {
      // Ignore cleanup errors during exit
    } finally {
      app.exit(0)
    }
  })()
})
