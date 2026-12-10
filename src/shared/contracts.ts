import type { ErrorCode } from './errors'

export type TimeDimension = 'liked' | 'published'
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
  publishedAt: number
  durationMs: number
  mediaType: MediaType
  isLive: boolean
  coverUrl: string | null
  localCoverPath: string | null
  status: WorkStatus
}

export interface WorkListItem {
  awemeId: string
  title: string
  authorName: string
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
  dimension: TimeDimension
  year?: number | 'unknown' | null
  month?: number | null
  mediaType?: 'all' | MediaType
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
  | 'export:works'
  | 'view:focusSearch'
  | 'view:toggleTheme'
  | 'app:openSettings'
  | 'app:checkUpdates'

export const MIN_VALID_YEAR = 2016
export const MAX_VALID_YEAR = 2035
