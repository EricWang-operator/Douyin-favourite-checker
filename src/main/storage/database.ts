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

const SCHEMA_VERSION = 2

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
  collectionFoldersCount: number
  cachedCoversCount: number
}

function syncTableFor(scope: LibraryScope = 'likes'): 'sync_state' | 'collection_sync_state' {
  return scope === 'collections' ? 'collection_sync_state' : 'sync_state'
}

function itemsTableFor(scope: LibraryScope = 'likes'): 'liked_items' | 'collected_items' {
  return scope === 'collections' ? 'collected_items' : 'liked_items'
}

function approxColFor(scope: LibraryScope = 'likes'): 'approx_liked_at' | 'approx_collected_at' {
  return scope === 'collections' ? 'approx_collected_at' : 'approx_liked_at'
}

function sourceColFor(scope: LibraryScope = 'likes'): 'liked_at_source' | 'collected_at_source' {
  return scope === 'collections' ? 'collected_at_source' : 'liked_at_source'
}

function effectiveTimestampSql(dimension: TimeDimension, scope: LibraryScope = 'likes'): string {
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

    // Ensure additive columns exist on pre-existing v1 `works` tables
    const columns = this.db.prepare('PRAGMA table_info(works)').all() as Array<{ name: string }>
    const existingCols = new Set(columns.map((c) => c.name))
    const additiveColumns: Array<[string, string]> = [
      ['author_sec_uid', 'TEXT'],
      ['author_avatar_url', 'TEXT'],
      ['category_l1', "TEXT NOT NULL DEFAULT ''"],
      ['category_l2', "TEXT NOT NULL DEFAULT ''"],
      ['hashtags_json', "TEXT NOT NULL DEFAULT '[]'"]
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
      lastVerifiedAt: row.last_verified_at == null ? null : Number(row.last_verified_at)
    }
  }

  listAccounts(): Account[] {
    const rows = this.db
      .prepare(
        'SELECT id, sec_uid, nickname, avatar_url, created_at, updated_at, last_verified_at FROM accounts ORDER BY updated_at DESC, created_at ASC'
      )
      .all() as Record<string, unknown>[]
    return rows.map((r) => this.mapAccount(r))
  }

  getAccount(accountId: string): Account | null {
    const row = this.db
      .prepare(
        'SELECT id, sec_uid, nickname, avatar_url, created_at, updated_at, last_verified_at FROM accounts WHERE id = ?'
      )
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
    return this.getAccount(id)!
  }

  updateAccountIdentity(
    accountId: string,
    identity: { secUid: string; nickname: string; avatarUrl: string | null }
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
         SET sec_uid = ?, nickname = ?, avatar_url = ?, updated_at = ?, last_verified_at = ?
         WHERE id = ?`
      )
      .run(identity.secUid, identity.nickname || '抖音用户', identity.avatarUrl, now, now, accountId)
    return this.getAccount(accountId)!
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
           )
           AND NOT EXISTS (SELECT 1 FROM liked_items l2 WHERE l2.aweme_id = w.aweme_id AND l2.account_id <> ?)
           AND NOT EXISTS (SELECT 1 FROM collected_items c2 WHERE c2.aweme_id = w.aweme_id AND c2.account_id <> ?)
           AND NOT EXISTS (SELECT 1 FROM collection_folder_items f2 WHERE f2.aweme_id = w.aweme_id AND f2.account_id <> ?)`
      )
      .all(accountId, accountId, accountId, accountId, accountId, accountId) as { path: string }[]

    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId)
      this.db
        .prepare(
          `DELETE FROM works
           WHERE NOT EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collected_items c WHERE c.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = works.aweme_id)`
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
    const label = scope === 'collections' ? '收藏' : '历史点赞'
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
        status, category_l1, category_l2, hashtags_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, ?, ?, ?)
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

    const upsertHeadStmt = this.db.prepare(`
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

    const insertHistoryStmt = this.db.prepare(`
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

        if (input.mode === 'head') {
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
             AND NOT EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = works.aweme_id)`
        )
        .all(...cleanIds) as Array<{ path: string }>

      this.db
        .prepare(
          `DELETE FROM works
           WHERE aweme_id IN (${placeholders})
             AND NOT EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collected_items c WHERE c.aweme_id = works.aweme_id)
             AND NOT EXISTS (SELECT 1 FROM collection_folder_items f WHERE f.aweme_id = works.aweme_id)`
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
      categorySource: classified.source
    }
  }

  private selectColsSql(scope: LibraryScope): string {
    const approxCol = approxColFor(scope)
    const sourceCol = sourceColFor(scope)
    return `w.aweme_id, w.title, w.author_name, w.author_avatar_url, w.published_at, w.duration_ms,
            w.media_type, w.is_live, w.cover_url, w.local_cover_path, w.status,
            w.category_l1, w.category_l2, w.hashtags_json,
            l.${approxCol} AS approx_time, l.${sourceCol} AS time_source, l.generation, l.position`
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
      collectionFoldersCount,
      cachedCoversCount
    }
  }
}
