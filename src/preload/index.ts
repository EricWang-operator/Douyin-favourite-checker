import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/channels'
import type {
  Account,
  AccountCreateOptions,
  AnalyticsSummary,
  AppSnapshot,
  AttentionKind,
  BatchActionState,
  BatchRemoveRequest,
  CollectionFolder,
  ExportFormat,
  ExportResult,
  LibraryScope,
  MediaDetail,
  MenuCommand,
  Preferences,
  PublishedAnalyticsSummary,
  SyncMode,
  SyncState,
  TimeDimension,
  TimelineSummary,
  UpdateInfo,
  WorkListItem,
  WorksPage,
  WorksQuery
} from '../shared/contracts'

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

export const dfcApi = {
  getSnapshot: (): Promise<AppSnapshot> => ipcRenderer.invoke(IPC.APP_GET_SNAPSHOT),
  createAccount: (options?: AccountCreateOptions): Promise<Account> =>
    ipcRenderer.invoke(IPC.ACCOUNT_CREATE, options),
  selectAccount: (accountId: string): Promise<AppSnapshot> =>
    ipcRenderer.invoke(IPC.ACCOUNT_SELECT, accountId),
  openLogin: (accountId?: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.ACCOUNT_OPEN_LOGIN, accountId),
  verifyAccount: (accountId: string): Promise<Account> =>
    ipcRenderer.invoke(IPC.ACCOUNT_VERIFY, accountId),
  logoutAccount: (accountId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.ACCOUNT_LOGOUT, accountId),
  deleteAccount: (accountId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.ACCOUNT_DELETE, accountId),

  startSync: (
    accountId: string,
    mode: SyncMode,
    scope: LibraryScope = 'likes'
  ): Promise<SyncState> => ipcRenderer.invoke(IPC.SYNC_START, accountId, mode, scope),
  pauseSync: (accountId?: string, scope?: LibraryScope): Promise<SyncState | null> =>
    ipcRenderer.invoke(IPC.SYNC_PAUSE, accountId, scope),
  stopSync: (accountId?: string, scope?: LibraryScope): Promise<SyncState | null> =>
    ipcRenderer.invoke(IPC.SYNC_STOP, accountId, scope),
  resetHistoryCursor: (accountId: string, scope: LibraryScope = 'likes'): Promise<SyncState> =>
    ipcRenderer.invoke(IPC.SYNC_RESET_HISTORY, accountId, scope),

  startBatchRemove: (req: BatchRemoveRequest): Promise<BatchActionState> =>
    ipcRenderer.invoke(IPC.BATCH_REMOVE_START, req),
  cancelBatchRemove: (): Promise<BatchActionState | null> =>
    ipcRenderer.invoke(IPC.BATCH_REMOVE_CANCEL),

  getTimeline: (
    accountId: string,
    dimension: TimeDimension,
    scope: LibraryScope = 'likes',
    folderId?: string | null
  ): Promise<TimelineSummary> =>
    ipcRenderer.invoke(IPC.LIBRARY_TIMELINE, accountId, dimension, scope, folderId ?? null),
  getCollectionFolders: (accountId: string): Promise<CollectionFolder[]> =>
    ipcRenderer.invoke(IPC.LIBRARY_FOLDERS, accountId),
  queryWorks: (query: WorksQuery): Promise<WorksPage> =>
    ipcRenderer.invoke(IPC.LIBRARY_QUERY, query),
  getRandomWork: (query: WorksQuery): Promise<WorkListItem | null> =>
    ipcRenderer.invoke(IPC.LIBRARY_RANDOM, query),
  getAnalytics: (accountId: string, dimension: TimeDimension): Promise<AnalyticsSummary> =>
    ipcRenderer.invoke(IPC.ANALYTICS_SUMMARY, accountId, dimension),
  getPublishedAnalytics: (accountId: string): Promise<PublishedAnalyticsSummary> =>
    ipcRenderer.invoke(IPC.ANALYTICS_PUBLISHED, accountId),

  resolveMedia: (accountId: string, awemeId: string): Promise<MediaDetail> =>
    ipcRenderer.invoke(IPC.MEDIA_RESOLVE, accountId, awemeId),
  openInBrowser: (awemeId: string): Promise<boolean> =>
    ipcRenderer.invoke(IPC.MEDIA_OPEN_IN_BROWSER, awemeId),

  exportWorks: (query: WorksQuery, format: ExportFormat): Promise<ExportResult> =>
    ipcRenderer.invoke(IPC.EXPORT_WORKS, query, format),
  exportDiagnostics: (): Promise<{ canceled: boolean; filePath?: string }> =>
    ipcRenderer.invoke(IPC.DIAGNOSTICS_EXPORT),
  openDataDir: (): Promise<string> => ipcRenderer.invoke(IPC.SYSTEM_OPEN_DATA_DIR),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke(IPC.SYSTEM_OPEN_EXTERNAL, url),
  updatePreferences: (patch: Partial<Preferences>): Promise<Preferences> =>
    ipcRenderer.invoke(IPC.PREFERENCES_UPDATE, patch),
  checkForUpdates: (): Promise<UpdateInfo> => ipcRenderer.invoke(IPC.UPDATER_CHECK),

  onSnapshot: (cb: (snapshot: AppSnapshot) => void) => subscribe(IPC.EVENT_SNAPSHOT, cb),
  onSyncProgress: (cb: (state: SyncState) => void) => subscribe(IPC.EVENT_SYNC_PROGRESS, cb),
  onBatchProgress: (cb: (state: BatchActionState) => void) =>
    subscribe(IPC.EVENT_BATCH_PROGRESS, cb),
  onAttention: (cb: (event: { accountId: string; kind: AttentionKind }) => void) =>
    subscribe(IPC.EVENT_ATTENTION, cb),
  onAuthError: (cb: (event: { accountId: string; message: string }) => void) =>
    subscribe(IPC.EVENT_AUTH_ERROR, cb),
  onMenuCommand: (cb: (command: MenuCommand) => void) => subscribe(IPC.EVENT_MENU_COMMAND, cb)
}

export type DfcApi = typeof dfcApi

contextBridge.exposeInMainWorld('dfc', dfcApi)
