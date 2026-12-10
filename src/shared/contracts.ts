import type { ErrorCode } from './errors'

export type TimeDimension = 'liked' | 'published'
export type LibraryScope = 'likes' | 'collections' | 'posts'
export type AppView = 'likes' | 'collections' | 'posts' | 'stats'
export type MediaType = 'video' | 'gallery'
export type WorkStatus = 'ok' | 'unavailable'
export type LikedAtSource = 'cursor_ms' | 'published_fallback'
export type SortOrder =
  | 'liked_desc'
  | 'liked_asc'
  | 'published_desc'
  | 'published_asc'
  | 'digg_desc'
  | 'comment_desc'
  | 'collect_desc'
  | 'share_desc'
  | 'play_desc'
  | 'engagement_desc'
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
  likesCount: number
  collectionsCount: number
  postsCount: number
  followerCount?: number | null
  followingCount?: number | null
  totalFavorited?: number | null
  awemeCount?: number | null
}

export interface AccountCreateOptions {
  openLogin?: boolean
  reuseEmpty?: boolean
}

export interface WorkMetrics {
  diggCount: number
  commentCount: number
  collectCount: number
  shareCount: number
  playCount: number
  downloadCount: number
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
  metrics?: WorkMetrics
  isTop?: boolean
  privateStatus?: number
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
  diggCount: number
  commentCount: number
  collectCount: number
  shareCount: number
  playCount: number
  downloadCount: number
  metricsUpdatedAt: number | null
  isTop?: boolean
  privateStatus?: number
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

export interface PublishedPeriodPoint {
  key: string
  label: string
  year: number
  month?: number
  postsCount: number
  diggCount: number
  commentCount: number
  collectCount: number
  shareCount: number
  playCount: number
  engagementCount: number
  avgEngagement: number
  avgDiggs: number
}

export interface PublishedPostPoint {
  awemeId: string
  title: string
  publishedAt: number
  durationMs: number
  mediaType: MediaType
  isLive: boolean
  isTop: boolean
  privateStatus: number
  coverUrl: string | null
  localCoverUrl: string | null
  category: string
  diggCount: number
  commentCount: number
  collectCount: number
  shareCount: number
  playCount: number
  engagementCount: number
}

export interface PublishedEngagementMixItem {
  key: 'digg' | 'collect' | 'comment' | 'share'
  label: string
  count: number
  percentage: number
}

export interface PublishedDiggTierItem {
  key: string
  label: string
  min: number
  max: number | null
  count: number
  percentage: number
}

export interface PublishedDurationPerfItem {
  key: 'short' | 'medium' | 'long' | 'extra_long' | 'gallery'
  label: string
  count: number
  percentage: number
  avgDiggs: number
  avgComments: number
  avgCollects: number
  avgShares: number
  avgEngagement: number
  totalEngagement: number
}

export interface PublishedCategoryPerfItem {
  category: string
  count: number
  percentage: number
  totalDiggs: number
  totalEngagement: number
  avgDiggs: number
  avgEngagement: number
}

export interface PublishedHeatmapCell {
  weekday: number
  slot: number
  count: number
  totalEngagement: number
  avgEngagement: number
  avgDiggs: number
}

export interface PublishedAnalyticsSummary {
  accountId: string
  accountStats: {
    followerCount: number | null
    followingCount: number | null
    totalFavorited: number | null
    awemeCount: number | null
  }
  totals: {
    postsCount: number
    videoCount: number
    galleryCount: number
    liveCount: number
    pinnedCount: number
    privateCount: number
    totalDiggs: number
    totalComments: number
    totalCollects: number
    totalShares: number
    totalPlays: number
    totalDownloads: number
    totalEngagement: number
    hasPlayCount: boolean
    avgDiggs: number
    medianDiggs: number
    avgEngagement: number
    maxDiggs: number
    totalDurationSec: number
    avgDurationSec: number
    collectToLikeRate: number
    commentToLikeRate: number
    shareToLikeRate: number
    engagementPerPlayRate: number | null
    earliestPublishedAt: number | null
    latestPublishedAt: number | null
    earliestYear: number | null
    latestYear: number | null
    lastMetricsUpdatedAt: number | null
  }
  monthlyTrends: PublishedPeriodPoint[]
  yearlyTrends: PublishedPeriodPoint[]
  posts: PublishedPostPoint[]
  engagementMix: PublishedEngagementMixItem[]
  diggTiers: PublishedDiggTierItem[]
  durationPerformance: PublishedDurationPerfItem[]
  categoryPerformance: PublishedCategoryPerfItem[]
  postingHeatmap: PublishedHeatmapCell[]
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
  postSyncState: SyncState | null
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
  | 'account:switch'
  | 'account:add'
  | 'sync:head'
  | 'sync:history'
  | 'sync:collectionsHead'
  | 'sync:collectionsHistory'
  | 'sync:postsHead'
  | 'sync:postsHistory'
  | 'nav:likes'
  | 'nav:collections'
  | 'nav:posts'
  | 'nav:stats'
  | 'export:works'
  | 'view:focusSearch'
  | 'view:toggleTheme'
  | 'app:openSettings'
  | 'app:checkUpdates'

export const MIN_VALID_YEAR = 2016
export const MAX_VALID_YEAR = 2035
