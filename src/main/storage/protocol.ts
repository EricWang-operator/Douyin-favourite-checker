import type {
  Account,
  Preferences,
  SyncMode,
  SyncState,
  TimeDimension,
  TimelineSummary,
  WorkListItem,
  WorksPage,
  WorksQuery
} from '../../shared/contracts'
import type { SaveLikedPageInput, SaveLikedPageResult, StorageStats, Store } from './database'

export interface StorageMethods {
  listAccounts: () => Account[]
  getAccount: (accountId: string) => Account | null
  createAccount: (id?: string) => Account
  updateAccountIdentity: (
    accountId: string,
    identity: { secUid: string; nickname: string; avatarUrl: string | null }
  ) => Account
  deleteAccount: (accountId: string) => string[]
  getSyncState: (accountId: string) => SyncState
  updateSyncState: (
    accountId: string,
    patch: Parameters<Store['updateSyncState']>[1]
  ) => SyncState
  getNextGeneration: (accountId: string, mode: SyncMode) => number
  resetHistoryCursor: (accountId: string) => SyncState
  saveLikedPage: (input: SaveLikedPageInput) => SaveLikedPageResult
  setLocalCover: (awemeId: string, filename: string) => void
  getLocalCover: (awemeId: string) => string | null
  listPendingCoverDownloads: (limit?: number) => Array<{ awemeId: string; coverUrl: string }>
  markWorkUnavailable: (awemeId: string) => void
  updateWorkCover: (awemeId: string, coverUrl: string) => void
  getTimelineSummary: (accountId: string, dimension: TimeDimension) => TimelineSummary
  queryWorks: (query: WorksQuery) => WorksPage
  getRandomWork: (query: WorksQuery) => WorkListItem | null
  exportWorks: (query: WorksQuery) => WorkListItem[]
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
