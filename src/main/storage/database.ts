import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { classifyWorkCategory } from '../../shared/categories'
import {
  MAX_VALID_YEAR,
  MIN_VALID_YEAR,
  type Account,
  type AnalyticsSummary,
  type AuthorStatItem,
  type CategoryStatItem,
  type CollectionFolder,
  type DurationBucketItem,
  type LibraryScope,
  type LikedAtSource,
  type Preferences,
  type PublishedAnalyticsSummary,
  type PublishedCategoryPerfItem,
  type PublishedDiggTierItem,
  type PublishedDurationPerfItem,
  type PublishedEngagementMixItem,
  type PublishedHeatmapCell,
  type PublishedPeriodPoint,
  type PublishedPostPoint,
  type SyncMode,
  type SyncState,
  type SyncStatus,
  type TimeDimension,
  type TimelineSummary,
  type WorkListItem,
  type WorkRecord,
  type WorksPage,
  type WorksQuery,
  type YearBucket,
  type YearlyTrendPoint
} from '../../shared/contracts'
import type { ErrorCode } from '../../shared/errors'

const SCHEMA_VERSION = 3

const DEFAULT_PREFERENCES: Preferences = {
  theme: 'system',
  defaultDimension: 'liked',
  playbackRate: 1,
  autoCheckUpdates: true,
  syncSpeed: 'fast'
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  sec_uid TEXT UNIQUE,
  nickname TEXT NOT NULL DEFAULT '抖音账号',
  avatar_url TEXT,
  follower_count INTEGER,
  following_count INTEGER,
  total_favorited INTEGER,
  aweme_count INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_verified_at INTEGER
);

CREATE TABLE IF NOT EXISTS works (
  aweme_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  author_sec_uid TEXT,
  author_avatar_url TEXT,
  published_at INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  media_type TEXT NOT NULL DEFAULT 'video',
  is_live INTEGER NOT NULL DEFAULT 0,
  cover_url TEXT,
  local_cover_path TEXT,
  status TEXT NOT NULL DEFAULT 'ok',
  category_l1 TEXT NOT NULL DEFAULT '',
  category_l2 TEXT NOT NULL DEFAULT '',
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  digg_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  collect_count INTEGER NOT NULL DEFAULT 0,
  share_count INTEGER NOT NULL DEFAULT 0,
  play_count INTEGER NOT NULL DEFAULT 0,
  download_count INTEGER NOT NULL DEFAULT 0,
  metrics_updated_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS liked_items (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  aweme_id TEXT NOT NULL REFERENCES works(aweme_id) ON DELETE CASCADE,
  generation INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  approx_liked_at INTEGER NOT NULL DEFAULT 0,
  liked_at_source TEXT NOT NULL DEFAULT 'published_fallback',
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, aweme_id)
);

CREATE INDEX IF NOT EXISTS idx_liked_order
  ON liked_items(account_id, generation DESC, position ASC);
CREATE INDEX IF NOT EXISTS idx_liked_approx_time
  ON liked_items(account_id, approx_liked_at DESC);
CREATE INDEX IF NOT EXISTS idx_works_published
  ON works(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_works_author
  ON works(author_name);

CREATE TABLE IF NOT EXISTS collected_items (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  aweme_id TEXT NOT NULL REFERENCES works(aweme_id) ON DELETE CASCADE,
  generation INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  approx_collected_at INTEGER NOT NULL DEFAULT 0,
  collected_at_source TEXT NOT NULL DEFAULT 'published_fallback',
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, aweme_id)
);

CREATE INDEX IF NOT EXISTS idx_collected_order
  ON collected_items(account_id, generation DESC, position ASC);
CREATE INDEX IF NOT EXISTS idx_collected_approx_time
  ON collected_items(account_id, approx_collected_at DESC);

CREATE TABLE IF NOT EXISTS collection_folders (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  folder_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  remote_count INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, folder_id)
);

CREATE TABLE IF NOT EXISTS collection_folder_items (
  account_id TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  aweme_id TEXT NOT NULL REFERENCES works(aweme_id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, folder_id, aweme_id),
  FOREIGN KEY (account_id, folder_id) REFERENCES collection_folders(account_id, folder_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_folder_items_folder
  ON collection_folder_items(account_id, folder_id, position ASC);

CREATE TABLE IF NOT EXISTS sync_state (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  mode TEXT,
  status TEXT NOT NULL DEFAULT 'idle',
  tail_cursor TEXT NOT NULL DEFAULT '0',
  history_done INTEGER NOT NULL DEFAULT 0,
  total_pages_synced INTEGER NOT NULL DEFAULT 0,
  session_pages INTEGER NOT NULL DEFAULT 0,
  session_new_items INTEGER NOT NULL DEFAULT 0,
  current_approx_year INTEGER,
  last_sync_at INTEGER,
  message TEXT,
  error_code TEXT
);

CREATE TABLE IF NOT EXISTS collection_sync_state (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  mode TEXT,
  status TEXT NOT NULL DEFAULT 'idle',
  tail_cursor TEXT NOT NULL DEFAULT '0',
  history_done INTEGER NOT NULL DEFAULT 0,
  total_pages_synced INTEGER NOT NULL DEFAULT 0,
  session_pages INTEGER NOT NULL DEFAULT 0,
  session_new_items INTEGER NOT NULL DEFAULT 0,
  current_approx_year INTEGER,
  last_sync_at INTEGER,
  message TEXT,
  error_code TEXT
);

CREATE TABLE IF NOT EXISTS posted_items (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  aweme_id TEXT NOT NULL REFERENCES works(aweme_id) ON DELETE CASCADE,
  generation INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  approx_posted_at INTEGER NOT NULL DEFAULT 0,
  posted_at_source TEXT NOT NULL DEFAULT 'published_fallback',
  is_top INTEGER NOT NULL DEFAULT 0,
  private_status INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  last_synced_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, aweme_id)
);

CREATE INDEX IF NOT EXISTS idx_posted_order
  ON posted_items(account_id, generation DESC, position ASC);
CREATE INDEX IF NOT EXISTS idx_posted_published
  ON posted_items(account_id, approx_posted_at DESC);

CREATE TABLE IF NOT EXISTS post_sync_state (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  mode TEXT,
  status TEXT NOT NULL DEFAULT 'idle',
  tail_cursor TEXT NOT NULL DEFAULT '0',
  history_done INTEGER NOT NULL DEFAULT 0,
  total_pages_synced INTEGER NOT NULL DEFAULT 0,
  session_pages INTEGER NOT NULL DEFAULT 0,
  session_new_items INTEGER NOT NULL DEFAULT 0,
  current_approx_year INTEGER,
  last_sync_at INTEGER,
  message TEXT,
  error_code TEXT
);

CREATE TABLE IF NOT EXISTS preferences (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
`

export interface SaveLikedItemInput {
  work: Omit<WorkRecord, 'localCoverPath' | 'status'>
  approxLikedAt: number
  likedAtSource: LikedAtSource
}

export interface SaveLikedPageInput {
  accountId: string
  scope?: LibraryScope
  mode: SyncMode
  generation: number
  startPosition: number
  nextCursor: string
  hasMore: boolean
  items: SaveLikedItemInput[]
  sessionPages: number
  sessionNewItems: number
  currentApproxYear: number | null
  message?: string | null
}

export interface SaveLikedPageResult {
  newItemsCount: number
  knownItemsCount: number
  totalItemsCount: number
  syncState: SyncState
}

export interface SaveCollectionFolderInput {
  folderId: string
  name: string
  coverUrl: string | null
  remoteCount: number
}

export interface StorageStats {
  accountsCount: number
  worksCount: number
  likedItemsCount: number
  collectedItemsCount: number
  postedItemsCount: number
  collectionFoldersCount: number
  cachedCoversCount: number
}

function syncTableFor(
  scope: LibraryScope = 'likes'
): 'sync_state' | 'collection_sync_state' | 'post_sync_state' {
  if (scope === 'collections') return 'collection_sync_state'
  if (scope === 'posts') return 'post_sync_state'
  return 'sync_state'
}

function itemsTableFor(
  scope: LibraryScope = 'likes'
): 'liked_items' | 'collected_items' | 'posted_items' {
  if (scope === 'collections') return 'collected_items'
  if (scope === 'posts') return 'posted_items'
  return 'liked_items'
}

function approxColFor(
  scope: LibraryScope = 'likes'
): 'approx_liked_at' | 'approx_collected_at' | 'approx_posted_at' {
  if (scope === 'collections') return 'approx_collected_at'
  if (scope === 'posts') return 'approx_posted_at'
  return 'approx_liked_at'
}

function sourceColFor(
  scope: LibraryScope = 'likes'
): 'liked_at_source' | 'collected_at_source' | 'posted_at_source' {
  if (scope === 'collections') return 'collected_at_source'
  if (scope === 'posts') return 'posted_at_source'
  return 'liked_at_source'
}

function effectiveTimestampSql(dimension: TimeDimension, scope: LibraryScope = 'likes'): string {
  if (scope === 'posts') {
    return 'w.published_at'
  }
  if (dimension === 'liked') {
    const col = approxColFor(scope)
    return `CASE WHEN l.${col} > 0 THEN l.${col} ELSE w.published_at END`
  }
  return 'w.published_at'
}

function parseHashtagsJson(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
    }
  } catch {
    // Ignore invalid JSON
  }
  return []
}

function buildCategoryStats(
  map: Map<string, { count: number; videoTagCount: number; inferredCount: number }>,
  total: number
): CategoryStatItem[] {
  if (total <= 0) return []
  return [...map.entries()]
    .map(([category, stats]) => ({
      category,
      count: stats.count,
      percentage: Math.round((stats.count / total) * 1000) / 10,
      videoTagCount: stats.videoTagCount,
      inferredCount: stats.inferredCount
    }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'zh-CN'))
}

const ACCOUNT_SELECT_SQL = `
  SELECT a.id, a.sec_uid, a.nickname, a.avatar_url,
         a.follower_count, a.following_count, a.total_favorited, a.aweme_count,
         a.created_at, a.updated_at, a.last_verified_at,
         (SELECT COUNT(*) FROM liked_items l WHERE l.account_id = a.id) AS likes_count,
         (SELECT COUNT(*) FROM collected_items c WHERE c.account_id = a.id) AS collections_count,
         (SELECT COUNT(*) FROM posted_items p WHERE p.account_id = a.id) AS posts_count
  FROM accounts a
`

export class Store {
  private readonly db: DatabaseSync

  constructor(private readonly filePath: string) {
    if (filePath !== ':memory:') {
      mkdirSync(dirname(filePath), { recursive: true })
    }
    this.db = new DatabaseSync(filePath)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
    this.migrate()
  }

  private migrate(): void {
    const row = this.db.prepare('PRAGMA user_version').get() as { user_version: number }
    const currentVersion = Number(row?.user_version ?? 0)
    if (currentVersion > 0 && currentVersion < SCHEMA_VERSION && this.filePath !== ':memory:') {
      const backupDir = join(dirname(this.filePath), 'backups')
      mkdirSync(backupDir, { recursive: true })
      if (existsSync(this.filePath)) {
        copyFileSync(this.filePath, join(backupDir, `db-v${currentVersion}-${Date.now()}.sqlite`))
      }
    }
    this.db.exec(SCHEMA_SQL)

    // Ensure additive columns exist on pre-existing v1/v2 `works` and `accounts` tables
    const accColumns = this.db.prepare('PRAGMA table_info(accounts)').all() as Array<{ name: string }>
    const existingAccCols = new Set(accColumns.map((c) => c.name))
    const additiveAccColumns: Array<[string, string]> = [
      ['follower_count', 'INTEGER'],
      ['following_count', 'INTEGER'],
      ['total_favorited', 'INTEGER'],
      ['aweme_count', 'INTEGER']
    ]
    for (const [col, def] of additiveAccColumns) {
      if (!existingAccCols.has(col)) {
        this.db.exec(`ALTER TABLE accounts ADD COLUMN ${col} ${def};`)
      }
    }

    const columns = this.db.prepare('PRAGMA table_info(works)').all() as Array<{ name: string }>
    const existingCols = new Set(columns.map((c) => c.name))
    const additiveColumns: Array<[string, string]> = [
      ['author_sec_uid', 'TEXT'],
      ['author_avatar_url', 'TEXT'],
      ['category_l1', "TEXT NOT NULL DEFAULT ''"],
      ['category_l2', "TEXT NOT NULL DEFAULT ''"],
      ['hashtags_json', "TEXT NOT NULL DEFAULT '[]'"],
      ['digg_count', 'INTEGER NOT NULL DEFAULT 0'],
      ['comment_count', 'INTEGER NOT NULL DEFAULT 0'],
      ['collect_count', 'INTEGER NOT NULL DEFAULT 0'],
      ['share_count', 'INTEGER NOT NULL DEFAULT 0'],
      ['play_count', 'INTEGER NOT NULL DEFAULT 0'],
      ['download_count', 'INTEGER NOT NULL DEFAULT 0'],
      ['metrics_updated_at', 'INTEGER']
    ]
    for (const [col, def] of additiveColumns) {
      if (!existingCols.has(col)) {
        this.db.exec(`ALTER TABLE works ADD COLUMN ${col} ${def};`)
      }
    }

    if (currentVersion < SCHEMA_VERSION) {
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`)
    }
  }

  close(): void {
    this.db.close()
  }

  private mapAccount(row: Record<string, unknown>): Account {
    return {
      id: String(row.id),
      secUid: row.sec_uid == null ? null : String(row.sec_uid),
      nickname: String(row.nickname ?? '抖音账号'),
      avatarUrl: row.avatar_url == null ? null : String(row.avatar_url),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      lastVerifiedAt: row.last_verified_at == null ? null : Number(row.last_verified_at),
      likesCount: Number(row.likes_count ?? 0),
      collectionsCount: Number(row.collections_count ?? 0),
      postsCount: Number(row.posts_count ?? 0),
      followerCount: row.follower_count == null ? null : Number(row.follower_count),
      followingCount: row.following_count == null ? null : Number(row.following_count),
      totalFavorited: row.total_favorited == null ? null : Number(row.total_favorited),
      awemeCount: row.aweme_count == null ? null : Number(row.aweme_count)
    }
  }

  listAccounts(): Account[] {
    const rows = this.db
      .prepare(`${ACCOUNT_SELECT_SQL} ORDER BY a.created_at ASC, a.id ASC`)
      .all() as Record<string, unknown>[]
    return rows.map((r) => this.mapAccount(r))
  }

  getAccount(accountId: string): Account | null {
    const row = this.db
      .prepare(`${ACCOUNT_SELECT_SQL} WHERE a.id = ?`)
      .get(accountId) as Record<string, unknown> | undefined
    return row ? this.mapAccount(row) : null
  }

  createAccount(id: string = randomUUID()): Account {
    const now = Math.floor(Date.now() / 1000)
    this.db
      .prepare(
        `INSERT INTO accounts (id, sec_uid, nickname, avatar_url, created_at, updated_at, last_verified_at)
         VALUES (?, NULL, ?, NULL, ?, ?, NULL)`
      )
      .run(id, '未登录抖音账号', now, now)
    this.db
      .prepare(
        `INSERT OR IGNORE INTO sync_state (account_id, mode, status, tail_cursor, history_done, total_pages_synced, session_pages, session_new_items)
         VALUES (?, NULL, 'idle', '0', 0, 0, 0, 0)`
      )
      .run(id)
    this.db
      .prepare(
        `INSERT OR IGNORE INTO collection_sync_state (account_id, mode, status, tail_cursor, history_done, total_pages_synced, session_pages, session_new_items)
         VALUES (?, NULL, 'idle', '0', 0, 0, 0, 0)`
      )
      .run(id)
    this.db
      .prepare(
        `INSERT OR IGNORE INTO post_sync_state (account_id, mode, status, tail_cursor, history_done, total_pages_synced, session_pages, session_new_items)
         VALUES (?, NULL, 'idle', '0', 0, 0, 0, 0)`
      )
      .run(id)
    return this.getAccount(id)!
  }

  updateAccountIdentity(
    accountId: string,
    identity: {
      secUid: string
      nickname: string
      avatarUrl: string | null
      followerCount?: number | null
      followingCount?: number | null
      totalFavorited?: number | null
      awemeCount?: number | null
    }
  ): Account {
    const now = Math.floor(Date.now() / 1000)
    const existing = this.db
      .prepare('SELECT id FROM accounts WHERE sec_uid = ? AND id <> ?')
      .get(identity.secUid, accountId) as { id: string } | undefined
    if (existing) {
      this.db.prepare('UPDATE accounts SET sec_uid = NULL WHERE id = ?').run(existing.id)
    }
    this.db
      .prepare(
        `UPDATE accounts
         SET sec_uid = ?, nickname = ?, avatar_url = ?,
             follower_count = COALESCE(?, follower_count),
             following_count = COALESCE(?, following_count),
             total_favorited = COALESCE(?, total_favorited),
             aweme_count = COALESCE(?, aweme_count),
             updated_at = ?, last_verified_at = ?
         WHERE id = ?`
      )
      .run(
        identity.secUid,
        identity.nickname || '抖音用户',
        identity.avatarUrl,
        identity.followerCount ?? null,
        identity.followingCount ?? null,
        identity.totalFavorited ?? null,
        identity.awemeCount ?? null,
        now,
        now,
        accountId
      )
    return this.getAccount(accountId)!
  }

  bindAccountIdentity(
    accountId: string,
    identity: {
      secUid: string
      nickname: string
      avatarUrl: string | null
      followerCount?: number | null
      followingCount?: number | null
      totalFavorited?: number | null
      awemeCount?: number | null
    }
  ): { account: Account; mergedFromAccountId: string | null } {
    const now = Math.floor(Date.now() / 1000)
    let mergedFromAccountId: string | null = null

    this.db.exec('BEGIN')
    try {
      const target = this.db.prepare('SELECT id FROM accounts WHERE id = ?').get(accountId) as
        | { id: string }
        | undefined
      if (!target) {
        throw new Error('账号不存在')
      }

      const existing = this.db
        .prepare('SELECT id, created_at FROM accounts WHERE sec_uid = ? AND id <> ?')
        .get(identity.secUid, accountId) as { id: string; created_at: number } | undefined

      const counts = this.db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM liked_items WHERE account_id = ?) AS likes_cnt,
             (SELECT COUNT(*) FROM collected_items WHERE account_id = ?) AS cols_cnt,
             (SELECT COUNT(*) FROM collection_folders WHERE account_id = ?) AS folders_cnt,
             (SELECT COUNT(*) FROM posted_items WHERE account_id = ?) AS posts_cnt`
        )
        .get(accountId, accountId, accountId, accountId) as {
        likes_cnt: number
        cols_cnt: number
        folders_cnt: number
        posts_cnt: number
      }

      const isTargetEmpty =
        Number(counts.likes_cnt) === 0 &&
        Number(counts.cols_cnt) === 0 &&
        Number(counts.folders_cnt) === 0 &&
        Number(counts.posts_cnt) === 0

      if (existing && isTargetEmpty) {
        this.db.prepare('UPDATE accounts SET sec_uid = NULL WHERE id = ?').run(existing.id)
        this.db
          .prepare('UPDATE liked_items SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)
        this.db
          .prepare('UPDATE collected_items SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)
        this.db
          .prepare('UPDATE posted_items SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)

        // collection_folder_items references collection_folders(account_id, folder_id) without ON UPDATE CASCADE
        this.db
          .prepare(
            `INSERT INTO collection_folders (account_id, folder_id, name, cover_url, remote_count, sort_order, updated_at)
             SELECT ?, folder_id, name, cover_url, remote_count, sort_order, updated_at
             FROM collection_folders
             WHERE account_id = ?`
          )
          .run(accountId, existing.id)
        this.db
          .prepare('UPDATE collection_folder_items SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)
        this.db.prepare('DELETE FROM collection_folders WHERE account_id = ?').run(existing.id)

        this.db.prepare('DELETE FROM sync_state WHERE account_id = ?').run(accountId)
        this.db
          .prepare('UPDATE sync_state SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)
        this.db.prepare('DELETE FROM collection_sync_state WHERE account_id = ?').run(accountId)
        this.db
          .prepare('UPDATE collection_sync_state SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)
        this.db.prepare('DELETE FROM post_sync_state WHERE account_id = ?').run(accountId)
        this.db
          .prepare('UPDATE post_sync_state SET account_id = ? WHERE account_id = ?')
          .run(accountId, existing.id)

        this.db
          .prepare(
            `UPDATE accounts
             SET sec_uid = ?, nickname = ?, avatar_url = ?,
                 follower_count = COALESCE(?, follower_count),
                 following_count = COALESCE(?, following_count),
                 total_favorited = COALESCE(?, total_favorited),
                 aweme_count = COALESCE(?, aweme_count),
                 created_at = ?, updated_at = ?, last_verified_at = ?
             WHERE id = ?`
          )
          .run(
            identity.secUid,
            identity.nickname || '抖音用户',
            identity.avatarUrl,
            identity.followerCount ?? null,
            identity.followingCount ?? null,
            identity.totalFavorited ?? null,
            identity.awemeCount ?? null,
            existing.created_at,
            now,
            now,
            accountId
          )

        this.db.prepare('DELETE FROM accounts WHERE id = ?').run(existing.id)

        const storedActive = this.getActiveAccountId()
        if (storedActive === existing.id) {
          this.setActiveAccountId(accountId)
        }
        mergedFromAccountId = existing.id
      } else {
        if (existing) {
          this.db.prepare('UPDATE accounts SET sec_uid = NULL WHERE id = ?').run(existing.id)
        }
        this.db
          .prepare(
            `UPDATE accounts
             SET sec_uid = ?, nickname = ?, avatar_url = ?,
                 follower_count = COALESCE(?, follower_count),
                 following_count = COALESCE(?, following_count),
                 total_favorited = COALESCE(?, total_favorited),
                 aweme_count = COALESCE(?, aweme_count),
                 updated_at = ?, last_verified_at = ?
             WHERE id = ?`
          )
          .run(
            identity.secUid,
            identity.nickname || '抖音用户',
            identity.avatarUrl,
            identity.followerCount ?? null,
            identity.followingCount ?? null,
            identity.totalFavorited ?? null,
            identity.awemeCount ?? null,
            now,
            now,
            accountId
          )
      }

      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }

    return {
      account: this.getAccount(accountId)!,
      mergedFromAccountId
    }
  }

  markAccountLoggedOut(accountId: string): Account | null {
    const now = Math.floor(Date.now() / 1000)
    this.db
      .prepare('UPDATE accounts SET last_verified_at = NULL, updated_at = ? WHERE id = ?')
      .run(now, accountId)
    return this.getAccount(accountId)
  }

  deleteAccount(accountId: string): string[] {
    const orphaned = this.db
      .prepare(
        `SELECT DISTINCT w.local_cover_path AS path
         FROM works w
         WHERE w.local_cover_path IS NOT NULL
           AND (
             EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = w.aweme_id AND l.account_id = ?)
             OR EXISTS (SELECT 1 FROM collected_items c WHERE c.aweme_id = w.aweme_id AND c.account_id = ?)
             OR EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = w.aweme_id AND f.account_id = ?)
             OR EXISTS (SELECT 1 FROM posted_items p WHERE p.aweme_id = w.aweme_id AND p.account_id = ?)
           )
           AND NOT EXISTS (SELECT 1 FROM liked_items l2 WHERE l2.aweme_id = w.aweme_id AND l2.account_id <> ?)
           AND NOT EXISTS (SELECT 1 FROM collected_items c2 WHERE c2.aweme_id = w.aweme_id AND c2.account_id <> ?)
           AND NOT EXISTS (SELECT 1 FROM collection_folder_items f2 WHERE f2.aweme_id = w.aweme_id AND f2.account_id <> ?)
           AND NOT EXISTS (SELECT 1 FROM posted_items p2 WHERE p2.aweme_id = w.aweme_id AND p2.account_id <> ?)`
      )
      .all(accountId, accountId, accountId, accountId, accountId, accountId, accountId, accountId) as {
      path: string
    }[]

    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId)
      this.db
        .prepare(
          `DELETE FROM works
           WHERE NOT EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collected_items c WHERE c.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM posted_items p WHERE p.aweme_id = works.aweme_id)`
        )
        .run()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return orphaned.map((r) => r.path)
  }

  getSyncState(accountId: string, scope: LibraryScope = 'likes'): SyncState {
    const syncTable = syncTableFor(scope)
    const itemsTable = itemsTableFor(scope)
    const row = this.db
      .prepare(
        `SELECT s.account_id, s.mode, s.status, s.tail_cursor, s.history_done,
                s.total_pages_synced, s.session_pages, s.session_new_items,
                s.current_approx_year, s.last_sync_at, s.message, s.error_code,
                (SELECT COUNT(*) FROM ${itemsTable} l WHERE l.account_id = s.account_id) AS total_items
         FROM ${syncTable} s
         WHERE s.account_id = ?`
      )
      .get(accountId) as Record<string, unknown> | undefined

    if (!row) {
      const totalRow = this.db
        .prepare(`SELECT COUNT(*) AS cnt FROM ${itemsTable} WHERE account_id = ?`)
        .get(accountId) as { cnt: number }
      return {
        accountId,
        scope,
        mode: null,
        status: 'idle',
        tailCursor: '0',
        historyDone: false,
        totalPagesSynced: 0,
        sessionPages: 0,
        sessionNewItems: 0,
        totalItems: Number(totalRow?.cnt ?? 0),
        currentApproxYear: null,
        lastSyncAt: null,
        message: null,
        errorCode: null,
        attentionRequired: null
      }
    }

    return {
      accountId: String(row.account_id),
      scope,
      mode: (row.mode as SyncMode | null) ?? null,
      status: (row.status as SyncStatus) ?? 'idle',
      tailCursor: String(row.tail_cursor ?? '0'),
      historyDone: Number(row.history_done) === 1,
      totalPagesSynced: Number(row.total_pages_synced ?? 0),
      sessionPages: Number(row.session_pages ?? 0),
      sessionNewItems: Number(row.session_new_items ?? 0),
      totalItems: Number(row.total_items ?? 0),
      currentApproxYear: row.current_approx_year == null ? null : Number(row.current_approx_year),
      lastSyncAt: row.last_sync_at == null ? null : Number(row.last_sync_at),
      message: row.message == null ? null : String(row.message),
      errorCode: (row.error_code as ErrorCode | null) ?? null,
      attentionRequired: null
    }
  }

  updateSyncState(
    accountId: string,
    patch: Partial<{
      mode: SyncMode | null
      status: SyncStatus
      tailCursor: string
      historyDone: boolean
      totalPagesSynced: number
      sessionPages: number
      sessionNewItems: number
      currentApproxYear: number | null
      lastSyncAt: number | null
      message: string | null
      errorCode: ErrorCode | null
    }>,
    scope: LibraryScope = 'likes'
  ): SyncState {
    const syncTable = syncTableFor(scope)
    this.db
      .prepare(
        `INSERT OR IGNORE INTO ${syncTable} (account_id, status, tail_cursor, history_done)
         VALUES (?, 'idle', '0', 0)`
      )
      .run(accountId)

    const fields: string[] = []
    const params: (string | number | null)[] = []

    if (patch.mode !== undefined) {
      fields.push('mode = ?')
      params.push(patch.mode)
    }
    if (patch.status !== undefined) {
      fields.push('status = ?')
      params.push(patch.status)
    }
    if (patch.tailCursor !== undefined) {
      fields.push('tail_cursor = ?')
      params.push(patch.tailCursor)
    }
    if (patch.historyDone !== undefined) {
      fields.push('history_done = ?')
      params.push(patch.historyDone ? 1 : 0)
    }
    if (patch.totalPagesSynced !== undefined) {
      fields.push('total_pages_synced = ?')
      params.push(patch.totalPagesSynced)
    }
    if (patch.sessionPages !== undefined) {
      fields.push('session_pages = ?')
      params.push(patch.sessionPages)
    }
    if (patch.sessionNewItems !== undefined) {
      fields.push('session_new_items = ?')
      params.push(patch.sessionNewItems)
    }
    if (patch.currentApproxYear !== undefined) {
      fields.push('current_approx_year = ?')
      params.push(patch.currentApproxYear)
    }
    if (patch.lastSyncAt !== undefined) {
      fields.push('last_sync_at = ?')
      params.push(patch.lastSyncAt)
    }
    if (patch.message !== undefined) {
      fields.push('message = ?')
      params.push(patch.message)
    }
    if (patch.errorCode !== undefined) {
      fields.push('error_code = ?')
      params.push(patch.errorCode)
    }

    if (fields.length > 0) {
      params.push(accountId)
      this.db.prepare(`UPDATE ${syncTable} SET ${fields.join(', ')} WHERE account_id = ?`).run(...params)
    }

    return this.getSyncState(accountId, scope)
  }

  getNextGeneration(accountId: string, mode: SyncMode, scope: LibraryScope = 'likes'): number {
    const itemsTable = itemsTableFor(scope)
    if (mode === 'head') {
      const row = this.db
        .prepare(`SELECT COALESCE(MAX(generation), 0) AS g FROM ${itemsTable} WHERE account_id = ?`)
        .get(accountId) as { g: number }
      return Number(row.g) + 1
    }
    const row = this.db
      .prepare(`SELECT COALESCE(MIN(generation), 1) AS g FROM ${itemsTable} WHERE account_id = ?`)
      .get(accountId) as { g: number }
    return Math.min(0, Number(row.g) - 1)
  }

  resetHistoryCursor(accountId: string, scope: LibraryScope = 'likes'): SyncState {
    const label =
      scope === 'collections' ? '收藏' : scope === 'posts' ? '发布作品' : '历史点赞'
    return this.updateSyncState(
      accountId,
      {
        tailCursor: '0',
        historyDone: false,
        status: 'idle',
        message: `已重置${label}同步断点，可重新扫描完整列表`,
        errorCode: null
      },
      scope
    )
  }

  private prepareUpsertWorkStmt() {
    return this.db.prepare(`
      INSERT INTO works (
        aweme_id, title, author_name, author_sec_uid, author_avatar_url,
        published_at, duration_ms, media_type, is_live, cover_url,
        status, category_l1, category_l2, hashtags_json,
        digg_count, comment_count, collect_count, share_count, play_count, download_count,
        metrics_updated_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(aweme_id) DO UPDATE SET
        title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE works.title END,
        author_name = CASE WHEN excluded.author_name <> '' THEN excluded.author_name ELSE works.author_name END,
        author_sec_uid = COALESCE(excluded.author_sec_uid, works.author_sec_uid),
        author_avatar_url = COALESCE(excluded.author_avatar_url, works.author_avatar_url),
        published_at = CASE WHEN excluded.published_at > 0 THEN excluded.published_at ELSE works.published_at END,
        duration_ms = CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE works.duration_ms END,
        media_type = excluded.media_type,
        is_live = excluded.is_live,
        cover_url = COALESCE(excluded.cover_url, works.cover_url),
        category_l1 = CASE WHEN excluded.category_l1 <> '' THEN excluded.category_l1 ELSE works.category_l1 END,
        category_l2 = CASE WHEN excluded.category_l2 <> '' THEN excluded.category_l2 ELSE works.category_l2 END,
        hashtags_json = CASE WHEN excluded.hashtags_json <> '[]' THEN excluded.hashtags_json ELSE works.hashtags_json END,
        digg_count = CASE WHEN excluded.metrics_updated_at IS NOT NULL THEN excluded.digg_count ELSE works.digg_count END,
        comment_count = CASE WHEN excluded.metrics_updated_at IS NOT NULL THEN excluded.comment_count ELSE works.comment_count END,
        collect_count = CASE WHEN excluded.metrics_updated_at IS NOT NULL THEN excluded.collect_count ELSE works.collect_count END,
        share_count = CASE WHEN excluded.metrics_updated_at IS NOT NULL THEN excluded.share_count ELSE works.share_count END,
        play_count = CASE WHEN excluded.metrics_updated_at IS NOT NULL THEN excluded.play_count ELSE works.play_count END,
        download_count = CASE WHEN excluded.metrics_updated_at IS NOT NULL THEN excluded.download_count ELSE works.download_count END,
        metrics_updated_at = COALESCE(excluded.metrics_updated_at, works.metrics_updated_at),
        updated_at = excluded.updated_at
    `)
  }

  private runUpsertWork(
    stmt: ReturnType<DatabaseSync['prepare']>,
    work: Omit<WorkRecord, 'localCoverPath' | 'status'>,
    now: number
  ): void {
    const hashtagsJson =
      Array.isArray(work.hashtags) && work.hashtags.length > 0 ? JSON.stringify(work.hashtags) : '[]'
    const m = work.metrics
    stmt.run(
      work.awemeId,
      work.title,
      work.authorName,
      work.authorSecUid ?? null,
      work.authorAvatarUrl ?? null,
      work.publishedAt,
      work.durationMs,
      work.mediaType,
      work.isLive ? 1 : 0,
      work.coverUrl,
      work.categoryL1 ?? '',
      work.categoryL2 ?? '',
      hashtagsJson,
      m?.diggCount ?? 0,
      m?.commentCount ?? 0,
      m?.collectCount ?? 0,
      m?.shareCount ?? 0,
      m?.playCount ?? 0,
      m?.downloadCount ?? 0,
      m ? now : null,
      now
    )
  }

  saveLikedPage(input: SaveLikedPageInput): SaveLikedPageResult {
    const scope: LibraryScope = input.scope ?? 'likes'
    const itemsTable = itemsTableFor(scope)
    const syncTable = syncTableFor(scope)
    const approxCol = approxColFor(scope)
    const sourceCol = sourceColFor(scope)

    const now = Math.floor(Date.now() / 1000)
    let newItemsCount = 0
    let knownItemsCount = 0

    const existsStmt = this.db.prepare(
      `SELECT 1 AS found FROM ${itemsTable} WHERE account_id = ? AND aweme_id = ?`
    )
    const upsertWorkStmt = this.prepareUpsertWorkStmt()

    const isPosts = scope === 'posts'
    const upsertHeadStmt = isPosts
      ? this.db.prepare(`
          INSERT INTO posted_items (
            account_id, aweme_id, generation, position, approx_posted_at, posted_at_source,
            is_top, private_status, first_seen_at, last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, aweme_id) DO UPDATE SET
            generation = excluded.generation,
            position = excluded.position,
            approx_posted_at = CASE
              WHEN excluded.approx_posted_at > 0 THEN excluded.approx_posted_at
              ELSE posted_items.approx_posted_at
            END,
            is_top = excluded.is_top,
            private_status = excluded.private_status,
            last_synced_at = excluded.last_synced_at
        `)
      : this.db.prepare(`
          INSERT INTO ${itemsTable} (
            account_id, aweme_id, generation, position, ${approxCol}, ${sourceCol}, first_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, aweme_id) DO UPDATE SET
            generation = excluded.generation,
            position = excluded.position,
            ${approxCol} = CASE
              WHEN ${itemsTable}.${sourceCol} = 'cursor_ms' AND ${itemsTable}.${approxCol} > 0
                THEN ${itemsTable}.${approxCol}
              ELSE excluded.${approxCol}
            END,
            ${sourceCol} = CASE
              WHEN ${itemsTable}.${sourceCol} = 'cursor_ms' AND ${itemsTable}.${approxCol} > 0
                THEN ${itemsTable}.${sourceCol}
              ELSE excluded.${sourceCol}
            END
        `)

    const insertHistoryStmt = isPosts
      ? this.db.prepare(`
          INSERT INTO posted_items (
            account_id, aweme_id, generation, position, approx_posted_at, posted_at_source,
            is_top, private_status, first_seen_at, last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, aweme_id) DO UPDATE SET
            generation = excluded.generation,
            position = excluded.position,
            approx_posted_at = CASE
              WHEN excluded.approx_posted_at > 0 THEN excluded.approx_posted_at
              ELSE posted_items.approx_posted_at
            END,
            is_top = excluded.is_top,
            private_status = excluded.private_status,
            last_synced_at = excluded.last_synced_at
        `)
      : this.db.prepare(`
          INSERT INTO ${itemsTable} (
            account_id, aweme_id, generation, position, ${approxCol}, ${sourceCol}, first_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, aweme_id) DO UPDATE SET
            ${approxCol} = CASE
              WHEN ${itemsTable}.${sourceCol} = 'published_fallback' AND excluded.${sourceCol} = 'cursor_ms'
                THEN excluded.${approxCol}
              ELSE ${itemsTable}.${approxCol}
            END,
            ${sourceCol} = CASE
              WHEN ${itemsTable}.${sourceCol} = 'published_fallback' AND excluded.${sourceCol} = 'cursor_ms'
                THEN 'cursor_ms'
              ELSE ${itemsTable}.${sourceCol}
            END
        `)

    this.db.exec('BEGIN')
    try {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO ${syncTable} (account_id, status, tail_cursor, history_done)
           VALUES (?, 'running', '0', 0)`
        )
        .run(input.accountId)

      let pos = input.startPosition
      for (const item of input.items) {
        const already = existsStmt.get(input.accountId, item.work.awemeId)
        if (already) {
          knownItemsCount++
        } else {
          newItemsCount++
        }

        this.runUpsertWork(upsertWorkStmt, item.work, now)

        if (isPosts) {
          const stmt = input.mode === 'head' ? upsertHeadStmt : insertHistoryStmt
          stmt.run(
            input.accountId,
            item.work.awemeId,
            input.generation,
            pos,
            item.approxLikedAt,
            item.likedAtSource,
            item.work.isTop ? 1 : 0,
            item.work.privateStatus ?? 0,
            now,
            now
          )
        } else if (input.mode === 'head') {
          upsertHeadStmt.run(
            input.accountId,
            item.work.awemeId,
            input.generation,
            pos,
            item.approxLikedAt,
            item.likedAtSource,
            now
          )
        } else {
          insertHistoryStmt.run(
            input.accountId,
            item.work.awemeId,
            input.generation,
            pos,
            item.approxLikedAt,
            item.likedAtSource,
            now
          )
        }
        pos++
      }

      if (input.mode === 'history') {
        this.db
          .prepare(
            `UPDATE ${syncTable}
             SET mode = 'history',
                 tail_cursor = ?,
                 history_done = ?,
                 total_pages_synced = total_pages_synced + 1,
                 session_pages = ?,
                 session_new_items = ?,
                 current_approx_year = ?,
                 last_sync_at = ?,
                 message = COALESCE(?, message),
                 error_code = NULL
             WHERE account_id = ?`
          )
          .run(
            input.nextCursor,
            input.hasMore ? 0 : 1,
            input.sessionPages,
            input.sessionNewItems + newItemsCount,
            input.currentApproxYear,
            now,
            input.message ?? null,
            input.accountId
          )
      } else {
        this.db
          .prepare(
            `UPDATE ${syncTable}
             SET mode = 'head',
                 total_pages_synced = total_pages_synced + 1,
                 session_pages = ?,
                 session_new_items = ?,
                 current_approx_year = ?,
                 last_sync_at = ?,
                 message = COALESCE(?, message),
                 error_code = NULL
             WHERE account_id = ?`
          )
          .run(
            input.sessionPages,
            input.sessionNewItems + newItemsCount,
            input.currentApproxYear,
            now,
            input.message ?? null,
            input.accountId
          )
      }

      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }

    const syncState = this.getSyncState(input.accountId, scope)
    return {
      newItemsCount,
      knownItemsCount,
      totalItemsCount: syncState.totalItems,
      syncState
    }
  }

  saveCollectionFolders(accountId: string, folders: SaveCollectionFolderInput[]): CollectionFolder[] {
    const now = Math.floor(Date.now() / 1000)
    const upsertStmt = this.db.prepare(`
      INSERT INTO collection_folders (account_id, folder_id, name, cover_url, remote_count, sort_order, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id, folder_id) DO UPDATE SET
        name = excluded.name,
        cover_url = COALESCE(excluded.cover_url, collection_folders.cover_url),
        remote_count = excluded.remote_count,
        sort_order = excluded.sort_order,
        updated_at = excluded.updated_at
    `)

    this.db.exec('BEGIN')
    try {
      const keepIds: string[] = []
      folders.forEach((f, idx) => {
        keepIds.push(f.folderId)
        upsertStmt.run(accountId, f.folderId, f.name, f.coverUrl, f.remoteCount, idx, now)
      })
      if (keepIds.length === 0) {
        this.db.prepare('DELETE FROM collection_folders WHERE account_id = ?').run(accountId)
      } else {
        const placeholders = keepIds.map(() => '?').join(', ')
        this.db
          .prepare(
            `DELETE FROM collection_folders WHERE account_id = ? AND folder_id NOT IN (${placeholders})`
          )
          .run(accountId, ...keepIds)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return this.listCollectionFolders(accountId)
  }

  saveCollectionFolderItems(input: {
    accountId: string
    folderId: string
    items: SaveLikedItemInput[]
    startPosition: number
    clearExisting?: boolean
  }): { savedCount: number } {
    const now = Math.floor(Date.now() / 1000)
    const upsertWorkStmt = this.prepareUpsertWorkStmt()
    const ensureCollectedStmt = this.db.prepare(`
      INSERT OR IGNORE INTO collected_items (
        account_id, aweme_id, generation, position, approx_collected_at, collected_at_source, first_seen_at
      ) VALUES (?, ?, 0, ?, ?, ?, ?)
    `)
    const upsertFolderItemStmt = this.db.prepare(`
      INSERT INTO collection_folder_items (account_id, folder_id, aweme_id, position, added_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(account_id, folder_id, aweme_id) DO UPDATE SET
        position = excluded.position,
        added_at = excluded.added_at
    `)

    this.db.exec('BEGIN')
    try {
      if (input.clearExisting) {
        this.db
          .prepare('DELETE FROM collection_folder_items WHERE account_id = ? AND folder_id = ?')
          .run(input.accountId, input.folderId)
      }
      let pos = input.startPosition
      for (const item of input.items) {
        this.runUpsertWork(upsertWorkStmt, item.work, now)
        ensureCollectedStmt.run(
          input.accountId,
          item.work.awemeId,
          pos,
          item.approxLikedAt,
          item.likedAtSource,
          now
        )
        upsertFolderItemStmt.run(input.accountId, input.folderId, item.work.awemeId, pos, now)
        pos++
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return { savedCount: input.items.length }
  }

  listCollectionFolders(accountId: string): CollectionFolder[] {
    const rows = this.db
      .prepare(
        `SELECT f.folder_id, f.name, f.cover_url, f.remote_count, f.sort_order, f.updated_at,
                (SELECT COUNT(*) FROM collection_folder_items fi WHERE fi.account_id = f.account_id AND fi.folder_id = f.folder_id) AS synced_count
         FROM collection_folders f
         WHERE f.account_id = ?
         ORDER BY f.sort_order ASC, f.updated_at DESC`
      )
      .all(accountId) as Record<string, unknown>[]

    return rows.map((r) => ({
      folderId: String(r.folder_id),
      name: String(r.name ?? ''),
      coverUrl: r.cover_url == null ? null : String(r.cover_url),
      remoteCount: Number(r.remote_count ?? 0),
      syncedCount: Number(r.synced_count ?? 0),
      sortOrder: Number(r.sort_order ?? 0),
      updatedAt: Number(r.updated_at ?? 0)
    }))
  }

  removeItemsLocally(accountId: string, scope: LibraryScope, awemeIds: string[]): string[] {
    const cleanIds = [...new Set(awemeIds.filter((id) => /^\d{1,30}$/.test(id)))]
    if (cleanIds.length === 0) return []
    const placeholders = cleanIds.map(() => '?').join(', ')

    this.db.exec('BEGIN')
    let orphaned: Array<{ path: string }> = []
    try {
      if (scope === 'likes') {
        this.db
          .prepare(`DELETE FROM liked_items WHERE account_id = ? AND aweme_id IN (${placeholders})`)
          .run(accountId, ...cleanIds)
      } else if (scope === 'posts') {
        this.db
          .prepare(`DELETE FROM posted_items WHERE account_id = ? AND aweme_id IN (${placeholders})`)
          .run(accountId, ...cleanIds)
      } else {
        this.db
          .prepare(
            `DELETE FROM collection_folder_items WHERE account_id = ? AND aweme_id IN (${placeholders})`
          )
          .run(accountId, ...cleanIds)
        this.db
          .prepare(
            `DELETE FROM collected_items WHERE account_id = ? AND aweme_id IN (${placeholders})`
          )
          .run(accountId, ...cleanIds)
      }

      orphaned = this.db
        .prepare(
          `SELECT local_cover_path AS path
           FROM works
           WHERE aweme_id IN (${placeholders})
             AND local_cover_path IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collected_items c WHERE c.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM posted_items p WHERE p.aweme_id = works.aweme_id)`
        )
        .all(...cleanIds) as Array<{ path: string }>

      this.db
        .prepare(
          `DELETE FROM works
           WHERE aweme_id IN (${placeholders})
             AND NOT EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collected_items c WHERE c.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM posted_items p WHERE p.aweme_id = works.aweme_id)`
        )
        .run(...cleanIds)

      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }

    return orphaned.map((r) => r.path)
  }

  setLocalCover(awemeId: string, filename: string): void {
    this.db.prepare('UPDATE works SET local_cover_path = ? WHERE aweme_id = ?').run(filename, awemeId)
  }

  getLocalCover(awemeId: string): string | null {
    const row = this.db
      .prepare('SELECT local_cover_path FROM works WHERE aweme_id = ?')
      .get(awemeId) as { local_cover_path: string | null } | undefined
    return row?.local_cover_path ?? null
  }

  listPendingCoverDownloads(limit = 50): Array<{ awemeId: string; coverUrl: string }> {
    const rows = this.db
      .prepare(
        `SELECT aweme_id, cover_url
         FROM works
         WHERE local_cover_path IS NULL AND cover_url IS NOT NULL AND status = 'ok'
         ORDER BY updated_at DESC
         LIMIT ?`
      )
      .all(limit) as Array<{ aweme_id: string; cover_url: string }>
    return rows.map((r) => ({ awemeId: r.aweme_id, coverUrl: r.cover_url }))
  }

  markWorkUnavailable(awemeId: string): void {
    this.db.prepare("UPDATE works SET status = 'unavailable', updated_at = ? WHERE aweme_id = ?").run(
      Math.floor(Date.now() / 1000),
      awemeId
    )
  }

  updateWorkCover(awemeId: string, coverUrl: string): void {
    this.db
      .prepare('UPDATE works SET cover_url = ?, updated_at = ? WHERE aweme_id = ?')
      .run(coverUrl, Math.floor(Date.now() / 1000), awemeId)
  }

  getTimelineSummary(
    accountId: string,
    dimension: TimeDimension,
    scope: LibraryScope = 'likes',
    folderId?: string | null
  ): TimelineSummary {
    const itemsTable = itemsTableFor(scope)
    const tsSql = effectiveTimestampSql(dimension, scope)
    const useFolder = scope === 'collections' && Boolean(folderId)
    const folderJoin = useFolder
      ? 'JOIN collection_folder_items fi ON fi.account_id = l.account_id AND fi.aweme_id = l.aweme_id AND fi.folder_id = ?'
      : ''
    const params: string[] = useFolder ? [folderId!, accountId] : [accountId]

    const rows = this.db
      .prepare(
        `SELECT
           CAST(strftime('%Y', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) AS yr,
           CAST(strftime('%m', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) AS mo,
           COUNT(*) AS cnt
         FROM ${itemsTable} l
         ${folderJoin}
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE l.account_id = ?
         GROUP BY yr, mo
         ORDER BY yr DESC, mo DESC`
      )
      .all(...params) as Array<{ yr: number | null; mo: number | null; cnt: number }>

    const yearMap = new Map<number, YearBucket>()
    let totalCount = 0
    let unknownCount = 0

    for (const row of rows) {
      const cnt = Number(row.cnt)
      totalCount += cnt
      const yr = row.yr == null ? NaN : Number(row.yr)
      const mo = row.mo == null ? NaN : Number(row.mo)
      if (!Number.isInteger(yr) || yr < MIN_VALID_YEAR || yr > MAX_VALID_YEAR) {
        unknownCount += cnt
        continue
      }
      let bucket = yearMap.get(yr)
      if (!bucket) {
        bucket = { year: yr, count: 0, months: [] }
        yearMap.set(yr, bucket)
      }
      bucket.count += cnt
      if (Number.isInteger(mo) && mo >= 1 && mo <= 12) {
        bucket.months.push({ month: mo, count: cnt })
      }
    }

    const years = [...yearMap.values()].sort((a, b) => b.year - a.year)
    for (const y of years) {
      y.months.sort((a, b) => b.month - a.month)
    }

    return { totalCount, unknownCount, years }
  }

  private buildQueryParts(query: WorksQuery): {
    fromSql: string
    whereSql: string
    params: (string | number)[]
    scope: LibraryScope
    useFolder: boolean
  } {
    const scope: LibraryScope = query.scope ?? 'likes'
    const itemsTable = itemsTableFor(scope)
    const tsSql = effectiveTimestampSql(query.dimension, scope)
    const useFolder = scope === 'collections' && Boolean(query.folderId)
    const fromSql = useFolder
      ? `FROM ${itemsTable} l
         JOIN collection_folder_items fi ON fi.account_id = l.account_id AND fi.aweme_id = l.aweme_id AND fi.folder_id = ?
         JOIN works w ON w.aweme_id = l.aweme_id`
      : `FROM ${itemsTable} l
         JOIN works w ON w.aweme_id = l.aweme_id`

    const clauses: string[] = ['l.account_id = ?']
    const params: (string | number)[] = useFolder ? [query.folderId!, query.accountId] : [query.accountId]

    if (query.year === 'unknown') {
      clauses.push(
        `(${tsSql} <= 0 OR CAST(strftime('%Y', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) NOT BETWEEN ${MIN_VALID_YEAR} AND ${MAX_VALID_YEAR})`
      )
    } else if (typeof query.year === 'number') {
      clauses.push(`CAST(strftime('%Y', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) = ?`)
      params.push(query.year)
      if (typeof query.month === 'number' && query.month >= 1 && query.month <= 12) {
        clauses.push(`CAST(strftime('%m', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) = ?`)
        params.push(query.month)
      }
    }

    if (query.mediaType && query.mediaType !== 'all') {
      clauses.push('w.media_type = ?')
      params.push(query.mediaType)
    }

    if (query.authorName) {
      if (query.authorName === '未知作者') {
        clauses.push("(TRIM(w.author_name) = '' OR w.author_name = '未知作者')")
      } else {
        clauses.push('w.author_name = ?')
        params.push(query.authorName)
      }
    }

    const search = query.search?.trim()
    if (search) {
      const escaped = search.replace(/[\\%_]/g, '\\$&')
      const like = `%${escaped}%`
      clauses.push("(w.title LIKE ? ESCAPE '\\' OR w.author_name LIKE ? ESCAPE '\\')")
      params.push(like, like)
    }

    return { fromSql, whereSql: clauses.join(' AND '), params, scope, useFolder }
  }

  private buildOrderSql(sort: WorksQuery['sort'], useFolder = false): string {
    switch (sort) {
      case 'liked_asc':
        return useFolder
          ? 'ORDER BY fi.position DESC, l.generation ASC, l.position DESC, w.published_at ASC'
          : 'ORDER BY l.generation ASC, l.position DESC, w.published_at ASC, w.aweme_id ASC'
      case 'published_desc':
        return 'ORDER BY w.published_at DESC, l.generation DESC, l.position ASC'
      case 'published_asc':
        return 'ORDER BY w.published_at ASC, l.generation ASC, l.position DESC'
      case 'digg_desc':
        return 'ORDER BY w.digg_count DESC, w.published_at DESC'
      case 'comment_desc':
        return 'ORDER BY w.comment_count DESC, w.published_at DESC'
      case 'collect_desc':
        return 'ORDER BY w.collect_count DESC, w.published_at DESC'
      case 'share_desc':
        return 'ORDER BY w.share_count DESC, w.published_at DESC'
      case 'play_desc':
        return 'ORDER BY w.play_count DESC, w.digg_count DESC, w.published_at DESC'
      case 'engagement_desc':
        return 'ORDER BY (w.digg_count + w.comment_count + w.collect_count + w.share_count) DESC, w.published_at DESC'
      case 'liked_desc':
      default:
        return useFolder
          ? 'ORDER BY fi.position ASC, l.generation DESC, l.position ASC, w.published_at DESC'
          : 'ORDER BY l.generation DESC, l.position ASC, w.published_at DESC'
    }
  }

  private mapWorkRow(row: Record<string, unknown>): WorkListItem {
    const awemeId = String(row.aweme_id)
    const localCoverPath = row.local_cover_path == null ? null : String(row.local_cover_path)
    const title = String(row.title ?? '')
    const categoryL1 = typeof row.category_l1 === 'string' ? row.category_l1 : ''
    const categoryL2 = typeof row.category_l2 === 'string' ? row.category_l2 : ''
    const hashtags = parseHashtagsJson(row.hashtags_json)
    const classified = classifyWorkCategory({ categoryL1, categoryL2, hashtags, title })

    return {
      awemeId,
      title,
      authorName: String(row.author_name ?? ''),
      authorAvatarUrl: row.author_avatar_url == null ? null : String(row.author_avatar_url),
      publishedAt: Number(row.published_at ?? 0),
      durationMs: Number(row.duration_ms ?? 0),
      mediaType: row.media_type === 'gallery' ? 'gallery' : 'video',
      isLive: Number(row.is_live) === 1,
      coverUrl: row.cover_url == null ? null : String(row.cover_url),
      localCoverUrl: localCoverPath ? `dfc-media://cover/${awemeId}` : null,
      status: row.status === 'unavailable' ? 'unavailable' : 'ok',
      approxLikedAt: Number(row.approx_time ?? 0),
      likedAtSource: row.time_source === 'cursor_ms' ? 'cursor_ms' : 'published_fallback',
      generation: Number(row.generation ?? 0),
      position: Number(row.position ?? 0),
      category: classified.category,
      categorySource: classified.source,
      diggCount: Number(row.digg_count ?? 0),
      commentCount: Number(row.comment_count ?? 0),
      collectCount: Number(row.collect_count ?? 0),
      shareCount: Number(row.share_count ?? 0),
      playCount: Number(row.play_count ?? 0),
      downloadCount: Number(row.download_count ?? 0),
      metricsUpdatedAt: row.metrics_updated_at == null ? null : Number(row.metrics_updated_at),
      ...(row.is_top !== undefined ? { isTop: Number(row.is_top) === 1 } : {}),
      ...(row.private_status !== undefined ? { privateStatus: Number(row.private_status ?? 0) } : {})
    }
  }

  private selectColsSql(scope: LibraryScope): string {
    const approxCol = approxColFor(scope)
    const sourceCol = sourceColFor(scope)
    const postExtra = scope === 'posts' ? ', l.is_top, l.private_status' : ''
    return `w.aweme_id, w.title, w.author_name, w.author_avatar_url, w.published_at, w.duration_ms,
            w.media_type, w.is_live, w.cover_url, w.local_cover_path, w.status,
            w.category_l1, w.category_l2, w.hashtags_json,
            w.digg_count, w.comment_count, w.collect_count, w.share_count, w.play_count,
            w.download_count, w.metrics_updated_at,
            l.${approxCol} AS approx_time, l.${sourceCol} AS time_source, l.generation, l.position${postExtra}`
  }

  queryWorks(query: WorksQuery): WorksPage {
    const { fromSql, whereSql, params, scope, useFolder } = this.buildQueryParts(query)
    const orderSql = this.buildOrderSql(query.sort, useFolder)
    const limit = Math.min(Math.max(Number(query.limit ?? 120), 1), 1000)
    const offset = Math.max(Number(query.offset ?? 0), 0)
    const selectCols = this.selectColsSql(scope)

    if (query.category) {
      const allRows = this.db
        .prepare(
          `SELECT ${selectCols}
           ${fromSql}
           WHERE ${whereSql}
           ${orderSql}`
        )
        .all(...params) as Record<string, unknown>[]
      const matched = allRows
        .map((r) => this.mapWorkRow(r))
        .filter((item) => item.category === query.category)
      return {
        total: matched.length,
        items: matched.slice(offset, offset + limit)
      }
    }

    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         ${fromSql}
         WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number }

    const rows = this.db
      .prepare(
        `SELECT ${selectCols}
         ${fromSql}
         WHERE ${whereSql}
         ${orderSql}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Record<string, unknown>[]

    return {
      total: Number(countRow?.cnt ?? 0),
      items: rows.map((r) => this.mapWorkRow(r))
    }
  }

  getRandomWork(query: WorksQuery): WorkListItem | null {
    const { fromSql, whereSql, params, scope } = this.buildQueryParts(query)
    const selectCols = this.selectColsSql(scope)

    if (query.category) {
      const allRows = this.db
        .prepare(
          `SELECT ${selectCols}
           ${fromSql}
           WHERE ${whereSql}`
        )
        .all(...params) as Record<string, unknown>[]
      const matched = allRows
        .map((r) => this.mapWorkRow(r))
        .filter((item) => item.category === query.category)
      if (matched.length === 0) return null
      return matched[Math.floor(Math.random() * matched.length)] ?? null
    }

    const row = this.db
      .prepare(
        `SELECT ${selectCols}
         ${fromSql}
         WHERE ${whereSql}
         ORDER BY RANDOM()
         LIMIT 1`
      )
      .get(...params) as Record<string, unknown> | undefined
    return row ? this.mapWorkRow(row) : null
  }

  exportWorks(query: WorksQuery): WorkListItem[] {
    const { fromSql, whereSql, params, scope, useFolder } = this.buildQueryParts(query)
    const orderSql = this.buildOrderSql(query.sort, useFolder)
    const selectCols = this.selectColsSql(scope)
    const rows = this.db
      .prepare(
        `SELECT ${selectCols}
         ${fromSql}
         WHERE ${whereSql}
         ${orderSql}`
      )
      .all(...params) as Record<string, unknown>[]
    const mapped = rows.map((r) => this.mapWorkRow(r))
    return query.category ? mapped.filter((item) => item.category === query.category) : mapped
  }

  getAnalytics(accountId: string, dimension: TimeDimension = 'liked'): AnalyticsSummary {
    const likedTsSql = effectiveTimestampSql(dimension, 'likes')
    const collectedTsSql = effectiveTimestampSql(dimension, 'collections')

    const likedYearRows = this.db
      .prepare(
        `SELECT CAST(strftime('%Y', ${likedTsSql}, 'unixepoch', 'localtime') AS INTEGER) AS yr,
                COUNT(*) AS cnt
         FROM liked_items l
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE l.account_id = ?
         GROUP BY yr`
      )
      .all(accountId) as Array<{ yr: number | null; cnt: number }>

    const collectedYearRows = this.db
      .prepare(
        `SELECT CAST(strftime('%Y', ${collectedTsSql}, 'unixepoch', 'localtime') AS INTEGER) AS yr,
                COUNT(*) AS cnt
         FROM collected_items l
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE l.account_id = ?
         GROUP BY yr`
      )
      .all(accountId) as Array<{ yr: number | null; cnt: number }>

    const yearLikes = new Map<number, number>()
    const yearCollections = new Map<number, number>()
    let earliestYear: number | null = null
    let latestYear: number | null = null

    const registerYear = (yr: number | null) => {
      if (yr == null || !Number.isInteger(yr) || yr < MIN_VALID_YEAR || yr > MAX_VALID_YEAR) {
        return false
      }
      if (earliestYear === null || yr < earliestYear) earliestYear = yr
      if (latestYear === null || yr > latestYear) latestYear = yr
      return true
    }

    for (const r of likedYearRows) {
      const yr = r.yr == null ? null : Number(r.yr)
      if (registerYear(yr)) {
        yearLikes.set(yr!, (yearLikes.get(yr!) ?? 0) + Number(r.cnt))
      }
    }
    for (const r of collectedYearRows) {
      const yr = r.yr == null ? null : Number(r.yr)
      if (registerYear(yr)) {
        yearCollections.set(yr!, (yearCollections.get(yr!) ?? 0) + Number(r.cnt))
      }
    }

    const yearlyTrends: YearlyTrendPoint[] = []
    if (earliestYear !== null && latestYear !== null) {
      for (let yr = earliestYear; yr <= latestYear; yr++) {
        yearlyTrends.push({
          year: yr,
          likedCount: yearLikes.get(yr) ?? 0,
          collectedCount: yearCollections.get(yr) ?? 0
        })
      }
    }

    const workRows = this.db
      .prepare(
        `SELECT
           w.aweme_id,
           w.title,
           w.author_name,
           w.author_avatar_url,
           w.media_type,
           w.is_live,
           w.duration_ms,
           w.category_l1,
           w.category_l2,
           w.hashtags_json,
           CASE WHEN l.aweme_id IS NOT NULL THEN 1 ELSE 0 END AS is_liked,
           CASE WHEN c.aweme_id IS NOT NULL THEN 1 ELSE 0 END AS is_collected
         FROM works w
         LEFT JOIN liked_items l ON l.aweme_id = w.aweme_id AND l.account_id = ?
         LEFT JOIN collected_items c ON c.aweme_id = w.aweme_id AND c.account_id = ?
         WHERE l.aweme_id IS NOT NULL OR c.aweme_id IS NOT NULL`
      )
      .all(accountId, accountId) as Record<string, unknown>[]

    const folderCountRow = this.db
      .prepare('SELECT COUNT(*) AS cnt FROM collection_folders WHERE account_id = ?')
      .get(accountId) as { cnt: number }

    let likedCount = 0
    let collectedCount = 0
    let videoCount = 0
    let galleryCount = 0
    let liveCount = 0

    const authorMap = new Map<string, AuthorStatItem>()
    const catLikesMap = new Map<string, { count: number; videoTagCount: number; inferredCount: number }>()
    const catColsMap = new Map<string, { count: number; videoTagCount: number; inferredCount: number }>()
    const catAllMap = new Map<string, { count: number; videoTagCount: number; inferredCount: number }>()

    let srcVideoTag = 0
    let srcInferred = 0
    let srcUncategorized = 0

    const durationCounts = {
      short: 0,
      medium: 0,
      long: 0,
      extra_long: 0,
      gallery: 0
    }

    const bumpCat = (
      target: Map<string, { count: number; videoTagCount: number; inferredCount: number }>,
      category: string,
      source: 'video_tag' | 'inferred' | 'uncategorized'
    ) => {
      let entry = target.get(category)
      if (!entry) {
        entry = { count: 0, videoTagCount: 0, inferredCount: 0 }
        target.set(category, entry)
      }
      entry.count++
      if (source === 'video_tag') entry.videoTagCount++
      else if (source === 'inferred') entry.inferredCount++
    }

    for (const row of workRows) {
      const isLiked = Number(row.is_liked) === 1
      const isCollected = Number(row.is_collected) === 1
      if (isLiked) likedCount++
      if (isCollected) collectedCount++

      const mediaType = row.media_type === 'gallery' ? 'gallery' : 'video'
      if (mediaType === 'gallery') {
        galleryCount++
        durationCounts.gallery++
      } else {
        videoCount++
        const durSec = Number(row.duration_ms ?? 0) / 1000
        if (durSec <= 0 || durSec < 15) durationCounts.short++
        else if (durSec < 60) durationCounts.medium++
        else if (durSec < 180) durationCounts.long++
        else durationCounts.extra_long++
      }
      if (Number(row.is_live) === 1) liveCount++

      const authorName = String(row.author_name ?? '').trim() || '未知作者'
      const authorAvatarUrl = row.author_avatar_url == null ? null : String(row.author_avatar_url)
      let author = authorMap.get(authorName)
      if (!author) {
        author = {
          authorName,
          authorAvatarUrl,
          likedCount: 0,
          collectedCount: 0,
          totalUniqueCount: 0
        }
        authorMap.set(authorName, author)
      }
      if (!author.authorAvatarUrl && authorAvatarUrl) {
        author.authorAvatarUrl = authorAvatarUrl
      }
      author.totalUniqueCount++
      if (isLiked) author.likedCount++
      if (isCollected) author.collectedCount++

      const classified = classifyWorkCategory({
        categoryL1: typeof row.category_l1 === 'string' ? row.category_l1 : '',
        categoryL2: typeof row.category_l2 === 'string' ? row.category_l2 : '',
        hashtags: parseHashtagsJson(row.hashtags_json),
        title: String(row.title ?? '')
      })

      if (classified.source === 'video_tag') srcVideoTag++
      else if (classified.source === 'inferred') srcInferred++
      else srcUncategorized++

      bumpCat(catAllMap, classified.category, classified.source)
      if (isLiked) bumpCat(catLikesMap, classified.category, classified.source)
      if (isCollected) bumpCat(catColsMap, classified.category, classified.source)
    }

    const allAuthors = [...authorMap.values()]
    const topAuthorsByLikes = allAuthors
      .filter((a) => a.likedCount > 0)
      .sort((a, b) => b.likedCount - a.likedCount || b.totalUniqueCount - a.totalUniqueCount)
      .slice(0, 50)
    const topAuthorsByCollections = allAuthors
      .filter((a) => a.collectedCount > 0)
      .sort((a, b) => b.collectedCount - a.collectedCount || b.totalUniqueCount - a.totalUniqueCount)
      .slice(0, 50)
    const topAuthorsCombined = [...allAuthors]
      .sort((a, b) => b.totalUniqueCount - a.totalUniqueCount || b.likedCount - a.likedCount)
      .slice(0, 50)

    const uniqueWorksCount = workRows.length
    const pct = (n: number) => (uniqueWorksCount > 0 ? Math.round((n / uniqueWorksCount) * 1000) / 10 : 0)
    const rawBuckets: DurationBucketItem[] = [
      { key: 'short', label: '15 秒内短视频', count: durationCounts.short, percentage: pct(durationCounts.short) },
      { key: 'medium', label: '15–60 秒', count: durationCounts.medium, percentage: pct(durationCounts.medium) },
      { key: 'long', label: '1–3 分钟中视频', count: durationCounts.long, percentage: pct(durationCounts.long) },
      { key: 'extra_long', label: '3 分钟以上长视频', count: durationCounts.extra_long, percentage: pct(durationCounts.extra_long) },
      { key: 'gallery', label: '图集 / 实况', count: durationCounts.gallery, percentage: pct(durationCounts.gallery) }
    ]
    const durationBreakdown = rawBuckets.filter((b) => b.count > 0)

    return {
      accountId,
      dimension,
      totals: {
        likedCount,
        collectedCount,
        uniqueWorksCount,
        uniqueAuthorsCount: authorMap.size,
        collectionFoldersCount: Number(folderCountRow?.cnt ?? 0),
        videoCount,
        galleryCount,
        liveCount,
        earliestYear,
        latestYear
      },
      yearlyTrends,
      topAuthorsByLikes,
      topAuthorsByCollections,
      topAuthorsCombined,
      categoriesByLikes: buildCategoryStats(catLikesMap, likedCount),
      categoriesByCollections: buildCategoryStats(catColsMap, collectedCount),
      categoriesCombined: buildCategoryStats(catAllMap, uniqueWorksCount),
      categorySourceStats: {
        videoTagCount: srcVideoTag,
        inferredCount: srcInferred,
        uncategorizedCount: srcUncategorized,
        totalCount: uniqueWorksCount
      },
      durationBreakdown
    }
  }

  getPublishedAnalytics(accountId: string): PublishedAnalyticsSummary {
    const accRow = this.db
      .prepare(
        `SELECT follower_count, following_count, total_favorited, aweme_count
         FROM accounts
         WHERE id = ?`
      )
      .get(accountId) as Record<string, unknown> | undefined

    const accountStats = {
      followerCount: accRow?.follower_count == null ? null : Number(accRow.follower_count),
      followingCount: accRow?.following_count == null ? null : Number(accRow.following_count),
      totalFavorited: accRow?.total_favorited == null ? null : Number(accRow.total_favorited),
      awemeCount: accRow?.aweme_count == null ? null : Number(accRow.aweme_count)
    }

    const rows = this.db
      .prepare(
        `SELECT
           w.aweme_id, w.title, w.published_at, w.duration_ms, w.media_type, w.is_live,
           w.cover_url, w.local_cover_path, w.category_l1, w.category_l2, w.hashtags_json,
           w.digg_count, w.comment_count, w.collect_count, w.share_count, w.play_count,
           w.download_count, w.metrics_updated_at,
           p.is_top, p.private_status
         FROM posted_items p
         JOIN works w ON w.aweme_id = p.aweme_id
         WHERE p.account_id = ?
         ORDER BY w.published_at DESC, p.generation DESC, p.position ASC`
      )
      .all(accountId) as Record<string, unknown>[]

    let videoCount = 0
    let galleryCount = 0
    let liveCount = 0
    let pinnedCount = 0
    let privateCount = 0
    let totalDiggs = 0
    let totalComments = 0
    let totalCollects = 0
    let totalShares = 0
    let totalPlays = 0
    let totalDownloads = 0
    let maxDiggs = 0
    let totalDurationMs = 0
    let videoWithDurationCount = 0
    let earliestPublishedAt: number | null = null
    let latestPublishedAt: number | null = null
    let earliestYear: number | null = null
    let latestYear: number | null = null
    let lastMetricsUpdatedAt: number | null = null

    const diggValues: number[] = []
    const posts: PublishedPostPoint[] = []

    type PeriodAccum = {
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
    }
    const monthMap = new Map<string, PeriodAccum>()
    const yearMap = new Map<number, PeriodAccum>()

    const durBuckets: Record<
      'short' | 'medium' | 'long' | 'extra_long' | 'gallery',
      {
        label: string
        count: number
        diggs: number
        comments: number
        collects: number
        shares: number
        engagement: number
      }
    > = {
      short: { label: '15 秒内短视频', count: 0, diggs: 0, comments: 0, collects: 0, shares: 0, engagement: 0 },
      medium: { label: '15–60 秒', count: 0, diggs: 0, comments: 0, collects: 0, shares: 0, engagement: 0 },
      long: { label: '1–3 分钟中视频', count: 0, diggs: 0, comments: 0, collects: 0, shares: 0, engagement: 0 },
      extra_long: { label: '3 分钟以上长视频', count: 0, diggs: 0, comments: 0, collects: 0, shares: 0, engagement: 0 },
      gallery: { label: '图集 / 实况', count: 0, diggs: 0, comments: 0, collects: 0, shares: 0, engagement: 0 }
    }

    const catMap = new Map<string, { count: number; totalDiggs: number; totalEngagement: number }>()
    const heatmapAccum: Array<{ count: number; totalEngagement: number; totalDiggs: number }> =
      Array.from({ length: 42 }, () => ({ count: 0, totalEngagement: 0, totalDiggs: 0 }))

    const tierDefs: Array<{ key: string; label: string; min: number; max: number | null; count: number }> = [
      { key: '0_10', label: '0–10', min: 0, max: 10, count: 0 },
      { key: '11_100', label: '11–100', min: 11, max: 100, count: 0 },
      { key: '101_1k', label: '101–1千', min: 101, max: 1000, count: 0 },
      { key: '1k_1w', label: '1千–1万', min: 1001, max: 10000, count: 0 },
      { key: '1w_10w', label: '1万–10万', min: 10001, max: 100000, count: 0 },
      { key: '10w_plus', label: '10万+', min: 100001, max: null, count: 0 }
    ]

    for (const row of rows) {
      const awemeId = String(row.aweme_id)
      const title = String(row.title ?? '')
      const publishedAt = Number(row.published_at ?? 0)
      const durationMs = Number(row.duration_ms ?? 0)
      const mediaType = row.media_type === 'gallery' ? 'gallery' : 'video'
      const isLive = Number(row.is_live) === 1
      const isTop = Number(row.is_top) === 1
      const privateStatus = Number(row.private_status ?? 0)
      const localCoverPath = row.local_cover_path == null ? null : String(row.local_cover_path)
      const coverUrl = row.cover_url == null ? null : String(row.cover_url)

      const diggCount = Number(row.digg_count ?? 0)
      const commentCount = Number(row.comment_count ?? 0)
      const collectCount = Number(row.collect_count ?? 0)
      const shareCount = Number(row.share_count ?? 0)
      const playCount = Number(row.play_count ?? 0)
      const downloadCount = Number(row.download_count ?? 0)
      const engagementCount = diggCount + commentCount + collectCount + shareCount
      const metricsUpdatedAt = row.metrics_updated_at == null ? null : Number(row.metrics_updated_at)

      if (metricsUpdatedAt !== null && (lastMetricsUpdatedAt === null || metricsUpdatedAt > lastMetricsUpdatedAt)) {
        lastMetricsUpdatedAt = metricsUpdatedAt
      }

      if (mediaType === 'gallery') {
        galleryCount++
      } else {
        videoCount++
        if (durationMs > 0) {
          totalDurationMs += durationMs
          videoWithDurationCount++
        }
      }
      if (isLive) liveCount++
      if (isTop) pinnedCount++
      if (privateStatus > 0) privateCount++

      totalDiggs += diggCount
      totalComments += commentCount
      totalCollects += collectCount
      totalShares += shareCount
      totalPlays += playCount
      totalDownloads += downloadCount
      if (diggCount > maxDiggs) maxDiggs = diggCount
      diggValues.push(diggCount)

      for (const tier of tierDefs) {
        if (diggCount >= tier.min && (tier.max === null || diggCount <= tier.max)) {
          tier.count++
          break
        }
      }

      const classified = classifyWorkCategory({
        categoryL1: typeof row.category_l1 === 'string' ? row.category_l1 : '',
        categoryL2: typeof row.category_l2 === 'string' ? row.category_l2 : '',
        hashtags: parseHashtagsJson(row.hashtags_json),
        title
      })

      const catEntry = catMap.get(classified.category) ?? { count: 0, totalDiggs: 0, totalEngagement: 0 }
      catEntry.count++
      catEntry.totalDiggs += diggCount
      catEntry.totalEngagement += engagementCount
      catMap.set(classified.category, catEntry)

      const durKey: keyof typeof durBuckets =
        mediaType === 'gallery'
          ? 'gallery'
          : durationMs / 1000 < 15
            ? 'short'
            : durationMs / 1000 < 60
              ? 'medium'
              : durationMs / 1000 < 180
                ? 'long'
                : 'extra_long'
      const dbkt = durBuckets[durKey]
      dbkt.count++
      dbkt.diggs += diggCount
      dbkt.comments += commentCount
      dbkt.collects += collectCount
      dbkt.shares += shareCount
      dbkt.engagement += engagementCount

      posts.push({
        awemeId,
        title,
        publishedAt,
        durationMs,
        mediaType,
        isLive,
        isTop,
        privateStatus,
        coverUrl,
        localCoverUrl: localCoverPath ? `dfc-media://cover/${awemeId}` : null,
        category: classified.category,
        diggCount,
        commentCount,
        collectCount,
        shareCount,
        playCount,
        engagementCount
      })

      if (publishedAt > 0) {
        if (earliestPublishedAt === null || publishedAt < earliestPublishedAt) {
          earliestPublishedAt = publishedAt
        }
        if (latestPublishedAt === null || publishedAt > latestPublishedAt) {
          latestPublishedAt = publishedAt
        }

        const dt = new Date(publishedAt * 1000)
        const yr = dt.getFullYear()
        const mo = dt.getMonth() + 1
        if (yr >= MIN_VALID_YEAR && yr <= MAX_VALID_YEAR) {
          if (earliestYear === null || yr < earliestYear) earliestYear = yr
          if (latestYear === null || yr > latestYear) latestYear = yr

          const mKey = `${yr}-${String(mo).padStart(2, '0')}`
          let mp = monthMap.get(mKey)
          if (!mp) {
            mp = {
              key: mKey,
              label: mKey,
              year: yr,
              month: mo,
              postsCount: 0,
              diggCount: 0,
              commentCount: 0,
              collectCount: 0,
              shareCount: 0,
              playCount: 0,
              engagementCount: 0
            }
            monthMap.set(mKey, mp)
          }
          mp.postsCount++
          mp.diggCount += diggCount
          mp.commentCount += commentCount
          mp.collectCount += collectCount
          mp.shareCount += shareCount
          mp.playCount += playCount
          mp.engagementCount += engagementCount

          let yp = yearMap.get(yr)
          if (!yp) {
            yp = {
              key: String(yr),
              label: `${yr}年`,
              year: yr,
              postsCount: 0,
              diggCount: 0,
              commentCount: 0,
              collectCount: 0,
              shareCount: 0,
              playCount: 0,
              engagementCount: 0
            }
            yearMap.set(yr, yp)
          }
          yp.postsCount++
          yp.diggCount += diggCount
          yp.commentCount += commentCount
          yp.collectCount += collectCount
          yp.shareCount += shareCount
          yp.playCount += playCount
          yp.engagementCount += engagementCount

          const weekday = (dt.getDay() + 6) % 7 // 0=Mon..6=Sun
          const hr = dt.getHours()
          const slot = hr < 6 ? 0 : hr < 9 ? 1 : hr < 12 ? 2 : hr < 18 ? 3 : hr < 22 ? 4 : 5
          const cell = heatmapAccum[weekday * 6 + slot]!
          cell.count++
          cell.totalEngagement += engagementCount
          cell.totalDiggs += diggCount
        }
      }
    }

    const round1 = (val: number) => Math.round(val * 10) / 10
    const toPeriodPoint = (p: PeriodAccum): PublishedPeriodPoint => ({
      ...p,
      avgEngagement: p.postsCount > 0 ? round1(p.engagementCount / p.postsCount) : 0,
      avgDiggs: p.postsCount > 0 ? round1(p.diggCount / p.postsCount) : 0
    })

    const monthlyTrends: PublishedPeriodPoint[] = []
    if (monthMap.size > 0) {
      const sortedKeys = [...monthMap.keys()].sort()
      const firstKey = sortedKeys[0]!
      const lastKey = sortedKeys[sortedKeys.length - 1]!
      const [fy, fm] = firstKey.split('-').map(Number) as [number, number]
      const [ly, lm] = lastKey.split('-').map(Number) as [number, number]
      const spanMonths = (ly - fy) * 12 + (lm - fm) + 1
      if (spanMonths <= 60) {
        let curY = fy
        let curM = fm
        while (curY < ly || (curY === ly && curM <= lm)) {
          const k = `${curY}-${String(curM).padStart(2, '0')}`
          const existing = monthMap.get(k)
          monthlyTrends.push(
            existing
              ? toPeriodPoint(existing)
              : {
                  key: k,
                  label: k,
                  year: curY,
                  month: curM,
                  postsCount: 0,
                  diggCount: 0,
                  commentCount: 0,
                  collectCount: 0,
                  shareCount: 0,
                  playCount: 0,
                  engagementCount: 0,
                  avgEngagement: 0,
                  avgDiggs: 0
                }
          )
          curM++
          if (curM > 12) {
            curM = 1
            curY++
          }
        }
      } else {
        for (const k of sortedKeys) {
          monthlyTrends.push(toPeriodPoint(monthMap.get(k)!))
        }
      }
    }

    const yearlyTrends: PublishedPeriodPoint[] = []
    if (earliestYear !== null && latestYear !== null) {
      for (let yr = earliestYear; yr <= latestYear; yr++) {
        const existing = yearMap.get(yr)
        yearlyTrends.push(
          existing
            ? toPeriodPoint(existing)
            : {
                key: String(yr),
                label: `${yr}年`,
                year: yr,
                postsCount: 0,
                diggCount: 0,
                commentCount: 0,
                collectCount: 0,
                shareCount: 0,
                playCount: 0,
                engagementCount: 0,
                avgEngagement: 0,
                avgDiggs: 0
              }
        )
      }
    }

    posts.sort((a, b) => b.engagementCount - a.engagementCount || b.publishedAt - a.publishedAt)

    const postsCount = rows.length
    const totalEngagement = totalDiggs + totalComments + totalCollects + totalShares
    const hasPlayCount = totalPlays > 0

    diggValues.sort((a, b) => a - b)
    const medianDiggs =
      postsCount === 0
        ? 0
        : postsCount % 2 === 1
          ? diggValues[(postsCount - 1) / 2]!
          : round1((diggValues[postsCount / 2 - 1]! + diggValues[postsCount / 2]!) / 2)

    const pctOf = (part: number, whole: number) => (whole > 0 ? round1((part / whole) * 100) : 0)

    const engagementMix: PublishedEngagementMixItem[] = [
      { key: 'digg', label: '点赞', count: totalDiggs, percentage: pctOf(totalDiggs, totalEngagement) },
      { key: 'collect', label: '收藏', count: totalCollects, percentage: pctOf(totalCollects, totalEngagement) },
      { key: 'comment', label: '评论', count: totalComments, percentage: pctOf(totalComments, totalEngagement) },
      { key: 'share', label: '分享', count: totalShares, percentage: pctOf(totalShares, totalEngagement) }
    ]

    const diggTiers: PublishedDiggTierItem[] = tierDefs.map((t) => ({
      ...t,
      percentage: pctOf(t.count, postsCount)
    }))

    const durationPerformance: PublishedDurationPerfItem[] = (
      Object.entries(durBuckets) as Array<
        [keyof typeof durBuckets, (typeof durBuckets)[keyof typeof durBuckets]]
      >
    )
      .filter(([, b]) => b.count > 0)
      .map(([key, b]) => ({
        key,
        label: b.label,
        count: b.count,
        percentage: pctOf(b.count, postsCount),
        avgDiggs: round1(b.diggs / b.count),
        avgComments: round1(b.comments / b.count),
        avgCollects: round1(b.collects / b.count),
        avgShares: round1(b.shares / b.count),
        avgEngagement: round1(b.engagement / b.count),
        totalEngagement: b.engagement
      }))

    const categoryPerformance: PublishedCategoryPerfItem[] = [...catMap.entries()]
      .map(([category, stats]) => ({
        category,
        count: stats.count,
        percentage: pctOf(stats.count, postsCount),
        totalDiggs: stats.totalDiggs,
        totalEngagement: stats.totalEngagement,
        avgDiggs: round1(stats.totalDiggs / stats.count),
        avgEngagement: round1(stats.totalEngagement / stats.count)
      }))
      .sort((a, b) => b.count - a.count || b.totalEngagement - a.totalEngagement)

    const postingHeatmap: PublishedHeatmapCell[] = heatmapAccum.map((cell, idx) => ({
      weekday: Math.floor(idx / 6),
      slot: idx % 6,
      count: cell.count,
      totalEngagement: cell.totalEngagement,
      avgEngagement: cell.count > 0 ? round1(cell.totalEngagement / cell.count) : 0,
      avgDiggs: cell.count > 0 ? round1(cell.totalDiggs / cell.count) : 0
    }))

    return {
      accountId,
      accountStats,
      totals: {
        postsCount,
        videoCount,
        galleryCount,
        liveCount,
        pinnedCount,
        privateCount,
        totalDiggs,
        totalComments,
        totalCollects,
        totalShares,
        totalPlays,
        totalDownloads,
        totalEngagement,
        hasPlayCount,
        avgDiggs: postsCount > 0 ? round1(totalDiggs / postsCount) : 0,
        medianDiggs,
        avgEngagement: postsCount > 0 ? round1(totalEngagement / postsCount) : 0,
        maxDiggs,
        totalDurationSec: Math.round(totalDurationMs / 1000),
        avgDurationSec:
          videoWithDurationCount > 0 ? Math.round(totalDurationMs / 1000 / videoWithDurationCount) : 0,
        collectToLikeRate: pctOf(totalCollects, totalDiggs),
        commentToLikeRate: pctOf(totalComments, totalDiggs),
        shareToLikeRate: pctOf(totalShares, totalDiggs),
        engagementPerPlayRate: hasPlayCount ? pctOf(totalEngagement, totalPlays) : null,
        earliestPublishedAt,
        latestPublishedAt,
        earliestYear,
        latestYear,
        lastMetricsUpdatedAt
      },
      monthlyTrends,
      yearlyTrends,
      posts,
      engagementMix,
      diggTiers,
      durationPerformance,
      categoryPerformance,
      postingHeatmap
    }
  }

  getPreferences(): Preferences {
    const rows = this.db.prepare('SELECT key, value_json FROM preferences').all() as Array<{
      key: string
      value_json: string
    }>
    const prefs: Preferences = { ...DEFAULT_PREFERENCES }
    for (const row of rows) {
      try {
        const val = JSON.parse(row.value_json)
        if (row.key === 'theme' && (val === 'system' || val === 'light' || val === 'dark')) {
          prefs.theme = val
        } else if (row.key === 'defaultDimension' && (val === 'liked' || val === 'published')) {
          prefs.defaultDimension = val
        } else if (row.key === 'playbackRate' && typeof val === 'number' && val >= 0.5 && val <= 3) {
          prefs.playbackRate = val
        } else if (row.key === 'autoCheckUpdates' && typeof val === 'boolean') {
          prefs.autoCheckUpdates = val
        } else if (
          row.key === 'syncSpeed' &&
          (val === 'fast' || val === 'balanced' || val === 'safe')
        ) {
          prefs.syncSpeed = val
        }
      } catch {
        // Ignore corrupted preference entry
      }
    }
    return prefs
  }

  updatePreferences(patch: Partial<Preferences>): Preferences {
    const upsert = this.db.prepare(
      `INSERT INTO preferences (key, value_json) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
    )
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) {
        upsert.run(k, JSON.stringify(v))
      }
    }
    return this.getPreferences()
  }

  getActiveAccountId(): string | null {
    const row = this.db
      .prepare('SELECT value_json FROM preferences WHERE key = ?')
      .get('activeAccountId') as { value_json: string } | undefined
    if (!row) return null
    try {
      const val = JSON.parse(row.value_json)
      return typeof val === 'string' && val.length > 0 ? val : null
    } catch {
      return null
    }
  }

  setActiveAccountId(accountId: string | null): void {
    if (!accountId) {
      this.db.prepare('DELETE FROM preferences WHERE key = ?').run('activeAccountId')
      return
    }
    this.db
      .prepare(
        `INSERT INTO preferences (key, value_json) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
      )
      .run('activeAccountId', JSON.stringify(accountId))
  }

  getStats(): StorageStats {
    const accountsCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM accounts').get() as { c: number }).c
    )
    const worksCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM works').get() as { c: number }).c
    )
    const likedItemsCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM liked_items').get() as { c: number }).c
    )
    const collectedItemsCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM collected_items').get() as { c: number }).c
    )
    const postedItemsCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM posted_items').get() as { c: number }).c
    )
    const collectionFoldersCount = Number(
      (this.db.prepare('SELECT COUNT(*) AS c FROM collection_folders').get() as { c: number }).c
    )
    const cachedCoversCount = Number(
      (
        this.db
          .prepare('SELECT COUNT(*) AS c FROM works WHERE local_cover_path IS NOT NULL')
          .get() as { c: number }
      ).c
    )
    return {
      accountsCount,
      worksCount,
      likedItemsCount,
      collectedItemsCount,
      postedItemsCount,
      collectionFoldersCount,
      cachedCoversCount
    }
  }
}
