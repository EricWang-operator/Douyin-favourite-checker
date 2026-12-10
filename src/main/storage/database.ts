import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  MAX_VALID_YEAR,
  MIN_VALID_YEAR,
  type Account,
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
  type YearBucket
} from '../../shared/contracts'
import type { ErrorCode } from '../../shared/errors'

const SCHEMA_VERSION = 1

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
  published_at INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  media_type TEXT NOT NULL DEFAULT 'video',
  is_live INTEGER NOT NULL DEFAULT 0,
  cover_url TEXT,
  local_cover_path TEXT,
  status TEXT NOT NULL DEFAULT 'ok',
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

export interface StorageStats {
  accountsCount: number
  worksCount: number
  likedItemsCount: number
  cachedCoversCount: number
}

function effectiveTimestampSql(dimension: TimeDimension): string {
  if (dimension === 'liked') {
    return 'CASE WHEN l.approx_liked_at > 0 THEN l.approx_liked_at ELSE w.published_at END'
  }
  return 'w.published_at'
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
    return this.getAccount(id)!
  }

  updateAccountIdentity(
    accountId: string,
    identity: { secUid: string; nickname: string; avatarUrl: string | null }
  ): Account {
    const now = Math.floor(Date.now() / 1000)
    // Check if another local account already owns this secUid; if so, keep distinct or merge metadata safely
    const existing = this.db
      .prepare('SELECT id FROM accounts WHERE sec_uid = ? AND id <> ?')
      .get(identity.secUid, accountId) as { id: string } | undefined
    if (existing) {
      // Re-point sec_uid away from stale duplicate placeholder only if desired; here we throw clear conflict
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
        `SELECT w.local_cover_path AS path
         FROM works w
         JOIN liked_items l ON l.aweme_id = w.aweme_id
         WHERE l.account_id = ?
           AND w.local_cover_path IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM liked_items l2
             WHERE l2.aweme_id = w.aweme_id AND l2.account_id <> ?
           )`
      )
      .all(accountId, accountId) as { path: string }[]

    this.db.exec('BEGIN')
    try {
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(accountId)
      this.db
        .prepare(
          'DELETE FROM works WHERE NOT EXISTS (SELECT 1 FROM liked_items l WHERE l.aweme_id = works.aweme_id)'
        )
        .run()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    return orphaned.map((r) => r.path)
  }

  getSyncState(accountId: string): SyncState {
    const row = this.db
      .prepare(
        `SELECT s.account_id, s.mode, s.status, s.tail_cursor, s.history_done,
                s.total_pages_synced, s.session_pages, s.session_new_items,
                s.current_approx_year, s.last_sync_at, s.message, s.error_code,
                (SELECT COUNT(*) FROM liked_items l WHERE l.account_id = s.account_id) AS total_items
         FROM sync_state s
         WHERE s.account_id = ?`
      )
      .get(accountId) as Record<string, unknown> | undefined

    if (!row) {
      const totalRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM liked_items WHERE account_id = ?')
        .get(accountId) as { cnt: number }
      return {
        accountId,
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
    }>
  ): SyncState {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO sync_state (account_id, status, tail_cursor, history_done)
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
      this.db.prepare(`UPDATE sync_state SET ${fields.join(', ')} WHERE account_id = ?`).run(...params)
    }

    return this.getSyncState(accountId)
  }

  getNextGeneration(accountId: string, mode: SyncMode): number {
    if (mode === 'head') {
      const row = this.db
        .prepare('SELECT COALESCE(MAX(generation), 0) AS g FROM liked_items WHERE account_id = ?')
        .get(accountId) as { g: number }
      return Number(row.g) + 1
    }
    const row = this.db
      .prepare('SELECT COALESCE(MIN(generation), 1) AS g FROM liked_items WHERE account_id = ?')
      .get(accountId) as { g: number }
    return Math.min(0, Number(row.g) - 1)
  }

  resetHistoryCursor(accountId: string): SyncState {
    return this.updateSyncState(accountId, {
      tailCursor: '0',
      historyDone: false,
      status: 'idle',
      message: '已重置历史同步断点，可重新扫描完整点赞历史',
      errorCode: null
    })
  }

  saveLikedPage(input: SaveLikedPageInput): SaveLikedPageResult {
    const now = Math.floor(Date.now() / 1000)
    let newItemsCount = 0
    let knownItemsCount = 0

    const existsStmt = this.db.prepare(
      'SELECT 1 AS found FROM liked_items WHERE account_id = ? AND aweme_id = ?'
    )
    const upsertWorkStmt = this.db.prepare(`
      INSERT INTO works (
        aweme_id, title, author_name, published_at, duration_ms, media_type, is_live, cover_url, status, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?)
      ON CONFLICT(aweme_id) DO UPDATE SET
        title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE works.title END,
        author_name = CASE WHEN excluded.author_name <> '' THEN excluded.author_name ELSE works.author_name END,
        published_at = CASE WHEN excluded.published_at > 0 THEN excluded.published_at ELSE works.published_at END,
        duration_ms = CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE works.duration_ms END,
        media_type = excluded.media_type,
        is_live = excluded.is_live,
        cover_url = COALESCE(excluded.cover_url, works.cover_url),
        updated_at = excluded.updated_at
    `)

    const upsertLikedHeadStmt = this.db.prepare(`
      INSERT INTO liked_items (
        account_id, aweme_id, generation, position, approx_liked_at, liked_at_source, first_seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id, aweme_id) DO UPDATE SET
        generation = excluded.generation,
        position = excluded.position,
        approx_liked_at = CASE
          WHEN liked_items.liked_at_source = 'cursor_ms' AND liked_items.approx_liked_at > 0
            THEN liked_items.approx_liked_at
          ELSE excluded.approx_liked_at
        END,
        liked_at_source = CASE
          WHEN liked_items.liked_at_source = 'cursor_ms' AND liked_items.approx_liked_at > 0
            THEN liked_items.liked_at_source
          ELSE excluded.liked_at_source
        END
    `)

    const insertLikedHistoryStmt = this.db.prepare(`
      INSERT INTO liked_items (
        account_id, aweme_id, generation, position, approx_liked_at, liked_at_source, first_seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(account_id, aweme_id) DO UPDATE SET
        approx_liked_at = CASE
          WHEN liked_items.liked_at_source = 'published_fallback' AND excluded.liked_at_source = 'cursor_ms'
            THEN excluded.approx_liked_at
          ELSE liked_items.approx_liked_at
        END,
        liked_at_source = CASE
          WHEN liked_items.liked_at_source = 'published_fallback' AND excluded.liked_at_source = 'cursor_ms'
            THEN 'cursor_ms'
          ELSE liked_items.liked_at_source
        END
    `)

    this.db.exec('BEGIN')
    try {
      let pos = input.startPosition
      for (const item of input.items) {
        const already = existsStmt.get(input.accountId, item.work.awemeId)
        if (already) {
          knownItemsCount++
        } else {
          newItemsCount++
        }

        upsertWorkStmt.run(
          item.work.awemeId,
          item.work.title,
          item.work.authorName,
          item.work.publishedAt,
          item.work.durationMs,
          item.work.mediaType,
          item.work.isLive ? 1 : 0,
          item.work.coverUrl,
          now
        )

        if (input.mode === 'head') {
          upsertLikedHeadStmt.run(
            input.accountId,
            item.work.awemeId,
            input.generation,
            pos,
            item.approxLikedAt,
            item.likedAtSource,
            now
          )
        } else {
          insertLikedHistoryStmt.run(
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
            `UPDATE sync_state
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
            `UPDATE sync_state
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

    const syncState = this.getSyncState(input.accountId)
    return {
      newItemsCount,
      knownItemsCount,
      totalItemsCount: syncState.totalItems,
      syncState
    }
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

  getTimelineSummary(accountId: string, dimension: TimeDimension): TimelineSummary {
    const tsSql = effectiveTimestampSql(dimension)
    const rows = this.db
      .prepare(
        `SELECT
           CAST(strftime('%Y', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) AS yr,
           CAST(strftime('%m', ${tsSql}, 'unixepoch', 'localtime') AS INTEGER) AS mo,
           COUNT(*) AS cnt
         FROM liked_items l
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE l.account_id = ?
         GROUP BY yr, mo
         ORDER BY yr DESC, mo DESC`
      )
      .all(accountId) as Array<{ yr: number | null; mo: number | null; cnt: number }>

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

  private buildWhereClause(query: WorksQuery): { whereSql: string; params: (string | number)[] } {
    const tsSql = effectiveTimestampSql(query.dimension)
    const clauses: string[] = ['l.account_id = ?']
    const params: (string | number)[] = [query.accountId]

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

    const search = query.search?.trim()
    if (search) {
      const escaped = search.replace(/[\\%_]/g, '\\$&')
      const like = `%${escaped}%`
      clauses.push("(w.title LIKE ? ESCAPE '\\' OR w.author_name LIKE ? ESCAPE '\\')")
      params.push(like, like)
    }

    return { whereSql: clauses.join(' AND '), params }
  }

  private buildOrderSql(sort: WorksQuery['sort']): string {
    switch (sort) {
      case 'liked_asc':
        return 'ORDER BY l.generation ASC, l.position DESC, w.published_at ASC, w.aweme_id ASC'
      case 'published_desc':
        return 'ORDER BY w.published_at DESC, l.generation DESC, l.position ASC'
      case 'published_asc':
        return 'ORDER BY w.published_at ASC, l.generation ASC, l.position DESC'
      case 'liked_desc':
      default:
        return 'ORDER BY l.generation DESC, l.position ASC, w.published_at DESC'
    }
  }

  private mapWorkRow(row: Record<string, unknown>): WorkListItem {
    const awemeId = String(row.aweme_id)
    const localCoverPath = row.local_cover_path == null ? null : String(row.local_cover_path)
    return {
      awemeId,
      title: String(row.title ?? ''),
      authorName: String(row.author_name ?? ''),
      publishedAt: Number(row.published_at ?? 0),
      durationMs: Number(row.duration_ms ?? 0),
      mediaType: row.media_type === 'gallery' ? 'gallery' : 'video',
      isLive: Number(row.is_live) === 1,
      coverUrl: row.cover_url == null ? null : String(row.cover_url),
      localCoverUrl: localCoverPath ? `dfc-media://cover/${awemeId}` : null,
      status: row.status === 'unavailable' ? 'unavailable' : 'ok',
      approxLikedAt: Number(row.approx_liked_at ?? 0),
      likedAtSource: row.liked_at_source === 'cursor_ms' ? 'cursor_ms' : 'published_fallback',
      generation: Number(row.generation ?? 0),
      position: Number(row.position ?? 0)
    }
  }

  queryWorks(query: WorksQuery): WorksPage {
    const { whereSql, params } = this.buildWhereClause(query)
    const orderSql = this.buildOrderSql(query.sort)
    const limit = Math.min(Math.max(Number(query.limit ?? 120), 1), 1000)
    const offset = Math.max(Number(query.offset ?? 0), 0)

    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM liked_items l
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number }

    const rows = this.db
      .prepare(
        `SELECT w.aweme_id, w.title, w.author_name, w.published_at, w.duration_ms,
                w.media_type, w.is_live, w.cover_url, w.local_cover_path, w.status,
                l.approx_liked_at, l.liked_at_source, l.generation, l.position
         FROM liked_items l
         JOIN works w ON w.aweme_id = l.aweme_id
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
    const { whereSql, params } = this.buildWhereClause(query)
    const row = this.db
      .prepare(
        `SELECT w.aweme_id, w.title, w.author_name, w.published_at, w.duration_ms,
                w.media_type, w.is_live, w.cover_url, w.local_cover_path, w.status,
                l.approx_liked_at, l.liked_at_source, l.generation, l.position
         FROM liked_items l
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE ${whereSql}
         ORDER BY RANDOM()
         LIMIT 1`
      )
      .get(...params) as Record<string, unknown> | undefined
    return row ? this.mapWorkRow(row) : null
  }

  exportWorks(query: WorksQuery): WorkListItem[] {
    const { whereSql, params } = this.buildWhereClause(query)
    const orderSql = this.buildOrderSql(query.sort)
    const rows = this.db
      .prepare(
        `SELECT w.aweme_id, w.title, w.author_name, w.published_at, w.duration_ms,
                w.media_type, w.is_live, w.cover_url, w.local_cover_path, w.status,
                l.approx_liked_at, l.liked_at_source, l.generation, l.position
         FROM liked_items l
         JOIN works w ON w.aweme_id = l.aweme_id
         WHERE ${whereSql}
         ${orderSql}`
      )
      .all(...params) as Record<string, unknown>[]
    return rows.map((r) => this.mapWorkRow(r))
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
    const cachedCoversCount = Number(
      (
        this.db
          .prepare('SELECT COUNT(*) AS c FROM works WHERE local_cover_path IS NOT NULL')
          .get() as { c: number }
      ).c
    )
    return { accountsCount, worksCount, likedItemsCount, cachedCoversCount }
  }
}
