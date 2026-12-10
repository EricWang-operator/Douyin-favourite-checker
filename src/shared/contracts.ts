import type { ErrorCode } from './errors'

export type TimeDimension = 'liked' | 'published'
export type LibraryScope = 'likes' | 'collections'
export type AppView = 'likes' | 'collections' | 'stats'
export type MediaType = 'video' | 'gallery'
export type WorkStatus = 'ok' | 'unavailable'
export type LikedAtSource = 'cursor_ms' | 'published_fallback'
export type SortOrder = 'liked_desc' | 'liked_asc' | 'published_desc' | 'published_asc'
export type ThemePreference = 'system' | 'light' | 'dark'
export type SyncSpeed = 'fast' | 'balanced' | 'safe'
export type EngineStatus = 'stopped' | 'starting' | 'ready' | 'visible' | 'failed'
export type SyncMode = 'head' | 'history'
export type SyncStatus = 'idle' | 'running' | 'paused' | 'completed' | 'error'
export type AttentionKind = 'login' | 'verification'
export type BatchActionStatus = 'idle' | 'running' | 'completed' | 'paused' | 'cancelled' | 'error'

export const GITHUB_REPO = 'EricWang-operator/Douyin-favourite-checker'
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_REPO}`

export interface Account {
  id: string
  secUid: string | null
  nickname: string
  avatarUrl: string | null
  createdAt: number
  updatedAt: number
  lastVerifiedAt: number | null
}

export interface WorkRecord {
  awemeId: string
  title: string
  authorName: string
  authorSecUid?: string | null
  authorAvatarUrl?: string | null
  publishedAt: number
  durationMs: number
  mediaType: MediaType
  isLive: boolean
  coverUrl: string | null
  localCoverPath: string | null
  status: WorkStatus
  categoryL1?: string
  categoryL2?: string
  hashtags?: string[]
}

export interface WorkListItem {
  awemeId: string
  title: string
  authorName: string
  authorAvatarUrl?: string | null
  publishedAt: number
  durationMs: number
  mediaType: MediaType
  isLive: boolean
  coverUrl: string | null
  localCoverUrl: string | null
  status: WorkStatus
  approxLikedAt: number
  likedAtSource: LikedAtSource
  generation: number
  position: number
  category?: string
  categorySource?: 'video_tag' | 'inferred' | 'uncategorized'
}

export interface CollectionFolder {
  folderId: string
  name: string
  coverUrl: string | null
  remoteCount: number
  syncedCount: number
  sortOrder: number
  updatedAt: number
}

export interface MonthBucket {
  month: number
  count: number
}

export interface YearBucket {
  year: number
  count: number
  months: MonthBucket[]
}

export interface TimelineSummary {
  totalCount: number
  unknownCount: number
  years: YearBucket[]
}

export interface WorksQuery {
  accountId: string
  scope?: LibraryScope
  folderId?: string | null
  dimension: TimeDimension
  year?: number | 'unknown' | null
  month?: number | null
  mediaType?: 'all' | MediaType
  authorName?: string | null
  category?: string | null
  search?: string
  sort?: SortOrder
  offset?: number
  limit?: number
}

export interface WorksPage {
  items: WorkListItem[]
  total: number
}

export interface SyncState {
  accountId: string
  scope: LibraryScope
  mode: SyncMode | null
  status: SyncStatus
  tailCursor: string
  historyDone: boolean
  totalPagesSynced: number
  sessionPages: number
  sessionNewItems: number
  totalItems: number
  currentApproxYear: number | null
  lastSyncAt: number | null
  message: string | null
  errorCode: ErrorCode | null
  attentionRequired: AttentionKind | null
}

export interface BatchRemoveRequest {
  accountId: string
  scope: LibraryScope
  awemeIds: string[]
}

export interface BatchFailedItem {
  awemeId: string
  code: ErrorCode
  message: string
}

export interface BatchActionState {
  accountId: string
  scope: LibraryScope
  status: BatchActionStatus
  total: number
  processed: number
  succeeded: number
  failed: number
  currentAwemeId: string | null
  succeededIds: string[]
  failedItems: BatchFailedItem[]
  message: string | null
  errorCode: ErrorCode | null
  attentionRequired: AttentionKind | null
}

export interface YearlyTrendPoint {
  year: number
  likedCount: number
  collectedCount: number
}

export interface AuthorStatItem {
  authorName: string
  authorAvatarUrl: string | null
  likedCount: number
  collectedCount: number
  totalUniqueCount: number
}

export interface CategoryStatItem {
  category: string
  count: number
  percentage: number
  videoTagCount: number
  inferredCount: number
}

export interface DurationBucketItem {
  key: 'short' | 'medium' | 'long' | 'extra_long' | 'gallery'
  label: string
  count: number
  percentage: number
}

export interface AnalyticsSummary {
  accountId: string
  dimension: TimeDimension
  totals: {
    likedCount: number
    collectedCount: number
    uniqueWorksCount: number
    uniqueAuthorsCount: number
    collectionFoldersCount: number
    videoCount: number
    galleryCount: number
    liveCount: number
    earliestYear: number | null
    latestYear: number | null
  }
  yearlyTrends: YearlyTrendPoint[]
  topAuthorsByLikes: AuthorStatItem[]
  topAuthorsByCollections: AuthorStatItem[]
  topAuthorsCombined: AuthorStatItem[]
  categoriesByLikes: CategoryStatItem[]
  categoriesByCollections: CategoryStatItem[]
  categoriesCombined: CategoryStatItem[]
  categorySourceStats: {
    videoTagCount: number
    inferredCount: number
    uncategorizedCount: number
    totalCount: number
  }
  durationBreakdown: DurationBucketItem[]
}

export interface MediaImage {
  url: string
  liveUrl: string | null
}

export interface MediaDetail {
  awemeId: string
  title: string
  authorName: string
  publishedAt: number
  mediaType: MediaType
  isLive: boolean
  videos: string[]
  images: MediaImage[]
  musicUrl: string | null
  coverUrl: string | null
  unavailableReason?: string
}

export interface Preferences {
  theme: ThemePreference
  defaultDimension: TimeDimension
  playbackRate: number
  autoCheckUpdates: boolean
  syncSpeed: SyncSpeed
}

export interface UpdateInfo {
  currentVersion: string
  latestVersion: string | null
  hasUpdate: boolean
  releaseUrl: string | null
  publishedAt: string | null
  checkedAt: number
  error?: string
}

export interface AppSnapshot {
  accounts: Account[]
  activeAccountId: string | null
  syncState: SyncState | null
  collectionSyncState: SyncState | null
  batchState: BatchActionState | null
  preferences: Preferences
  engineStatus: EngineStatus
  appVersion: string
}

export type ExportFormat = 'json' | 'csv'

export interface ExportResult {
  canceled: boolean
  filePath?: string
  count?: number
}

export type MenuCommand =
  | 'sync:head'
  | 'sync:history'
  | 'sync:collectionsHead'
  | 'sync:collectionsHistory'
  | 'nav:likes'
  | 'nav:collections'
  | 'nav:stats'
  | 'export:works'
  | 'view:focusSearch'
  | 'view:toggleTheme'
  | 'app:openSettings'
  | 'app:checkUpdates'

export const MIN_VALID_YEAR = 2016
export const MAX_VALID_YEAR = 2035
