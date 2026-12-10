import type {
  Account,
  AnalyticsSummary,
  CollectionFolder,
  LibraryScope,
  Preferences,
  PublishedAnalyticsSummary,
  SyncMode,
  SyncState,
  TimeDimension,
  TimelineSummary,
  WorkListItem,
  WorksPage,
  WorksQuery
} from '../../shared/contracts'
import type {
  SaveCollectionFolderInput,
  SaveLikedPageInput,
  SaveLikedPageResult,
  StorageStats,
  Store
} from './database'

export interface StorageMethods {
  listAccounts: () => Account[]
  getAccount: (accountId: string) => Account | null
  createAccount: (id?: string) => Account
  updateAccountIdentity: (
    accountId: string,
    identity: { secUid: string; nickname: string; avatarUrl: string | null }
  ) => Account
  bindAccountIdentity: (
    accountId: string,
    identity: { secUid: string; nickname: string; avatarUrl: string | null }
  ) => { account: Account; mergedFromAccountId: string | null }
  markAccountLoggedOut: (accountId: string) => Account | null
  getActiveAccountId: () => string | null
  setActiveAccountId: (accountId: string | null) => void
  deleteAccount: (accountId: string) => string[]
  getSyncState: (accountId: string, scope?: LibraryScope) => SyncState
  updateSyncState: (
    accountId: string,
    patch: Parameters<Store['updateSyncState']>[1],
    scope?: LibraryScope
  ) => SyncState
  getNextGeneration: (accountId: string, mode: SyncMode, scope?: LibraryScope) => number
  resetHistoryCursor: (accountId: string, scope?: LibraryScope) => SyncState
  saveLikedPage: (input: SaveLikedPageInput) => SaveLikedPageResult
  saveCollectionFolders: (accountId: string, folders: SaveCollectionFolderInput[]) => CollectionFolder[]
  saveCollectionFolderItems: (
    input: Parameters<Store['saveCollectionFolderItems']>[0]
  ) => { savedCount: number }
  listCollectionFolders: (accountId: string) => CollectionFolder[]
  removeItemsLocally: (accountId: string, scope: LibraryScope, awemeIds: string[]) => string[]
  setLocalCover: (awemeId: string, filename: string) => void
  getLocalCover: (awemeId: string) => string | null
  listPendingCoverDownloads: (limit?: number) => Array<{ awemeId: string; coverUrl: string }>
  markWorkUnavailable: (awemeId: string) => void
  updateWorkCover: (awemeId: string, coverUrl: string) => void
  getTimelineSummary: (
    accountId: string,
    dimension: TimeDimension,
    scope?: LibraryScope,
    folderId?: string | null
  ) => TimelineSummary
  queryWorks: (query: WorksQuery) => WorksPage
  getRandomWork: (query: WorksQuery) => WorkListItem | null
  exportWorks: (query: WorksQuery) => WorkListItem[]
  getAnalytics: (accountId: string, dimension?: TimeDimension) => AnalyticsSummary
  getPublishedAnalytics: (accountId: string) => PublishedAnalyticsSummary
  getPreferences: () => Preferences
  updatePreferences: (patch: Partial<Preferences>) => Preferences
  getStats: () => StorageStats
}

export type StorageMethodName = keyof StorageMethods

export interface WorkerRequest {
  id: string
  method: StorageMethodName | 'shutdown'
  args: unknown[]
}

export interface WorkerResponse {
  id: string
  ok: boolean
  result?: unknown
  error?: string
}
