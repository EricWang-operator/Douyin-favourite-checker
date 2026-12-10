import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/storage/database'
import { formatWorksAsCsv, formatWorksAsJson } from '../src/main/services/export-service'

describe('SQLite Store', () => {
  it('creates accounts, saves liked pages, and aggregates dual-dimension timelines', () => {
    const store = new Store(':memory:')
    const account = store.createAccount('acc-1')
    expect(account.id).toBe('acc-1')

    const updated = store.updateAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_TEST_SEC_UID',
      nickname: '测试号',
      avatarUrl: null
    })
    expect(updated.secUid).toBe('MS4wLjABAAAA_TEST_SEC_UID')

    const ts2021 = Math.floor(Date.UTC(2021, 5, 15, 12, 0, 0) / 1000)
    const ts2024 = Math.floor(Date.UTC(2024, 10, 20, 12, 0, 0) / 1000)
    const ts2019 = Math.floor(Date.UTC(2019, 2, 10, 12, 0, 0) / 1000)

    const saved = store.saveLikedPage({
      accountId: 'acc-1',
      mode: 'history',
      generation: 0,
      startPosition: 0,
      nextCursor: '1700000000000',
      hasMore: true,
      sessionPages: 1,
      sessionNewItems: 0,
      currentApproxYear: 2024,
      items: [
        {
          // Video published in 2019, liked in 2024!
          work: {
            awemeId: '1000000000000000001',
            title: '2019年的老视频',
            authorName: '怀旧作者',
            publishedAt: ts2019,
            durationMs: 12000,
            mediaType: 'video',
            isLive: false,
            coverUrl: 'https://p3-pc-sign.douyinpic.com/1.jpg'
          },
          approxLikedAt: ts2024,
          likedAtSource: 'cursor_ms'
        },
        {
          // Gallery published and liked in 2021
          work: {
            awemeId: '1000000000000000002',
            title: '2021年的风景图集',
            authorName: '摄影师',
            publishedAt: ts2021,
            durationMs: 0,
            mediaType: 'gallery',
            isLive: true,
            coverUrl: 'https://p3-pc-sign.douyinpic.com/2.jpg'
          },
          approxLikedAt: ts2021,
          likedAtSource: 'cursor_ms'
        }
      ]
    })

    expect(saved.newItemsCount).toBe(2)
    expect(saved.totalItemsCount).toBe(2)

    // Liked dimension should show 2024 and 2021
    const likedTimeline = store.getTimelineSummary('acc-1', 'liked')
    expect(likedTimeline.totalCount).toBe(2)
    expect(likedTimeline.years.map((y) => y.year)).toEqual([2024, 2021])

    // Published dimension should show 2021 and 2019
    const pubTimeline = store.getTimelineSummary('acc-1', 'published')
    expect(pubTimeline.years.map((y) => y.year)).toEqual([2021, 2019])

    // Filter by liked year 2024
    const page2024 = store.queryWorks({
      accountId: 'acc-1',
      dimension: 'liked',
      year: 2024
    })
    expect(page2024.total).toBe(1)
    expect(page2024.items[0]?.awemeId).toBe('1000000000000000001')

    // Search + mediaType filter
    const gallerySearch = store.queryWorks({
      accountId: 'acc-1',
      dimension: 'liked',
      mediaType: 'gallery',
      search: '风景'
    })
    expect(gallerySearch.total).toBe(1)
    expect(gallerySearch.items[0]?.awemeId).toBe('1000000000000000002')

    // Export formatting
    const exported = store.exportWorks({ accountId: 'acc-1', dimension: 'liked' })
    const json = formatWorksAsJson(exported)
    const csv = formatWorksAsCsv(exported)
    expect(json).toContain('1000000000000000001')
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('https://www.douyin.com/video/1000000000000000002')

    // Random pick
    const randomOne = store.getRandomWork({ accountId: 'acc-1', dimension: 'liked', year: 2021 })
    expect(randomOne?.awemeId).toBe('1000000000000000002')

    // Delete account cleans up works
    store.setLocalCover('1000000000000000001', '1000000000000000001.jpg')
    const orphans = store.deleteAccount('acc-1')
    expect(orphans).toEqual(['1000000000000000001.jpg'])
    expect(store.getStats().worksCount).toBe(0)

    store.close()
  })

  it('migrates v1 SQLite databases in-place and computes collections, folders, and analytics', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dfc-migrate-'))
    const dbFile = join(dir, 'library.sqlite')
    try {
      // Seed an authentic v1 database schema
      const rawDb = new DatabaseSync(dbFile)
      rawDb.exec(`
        CREATE TABLE accounts (
          id TEXT PRIMARY KEY, sec_uid TEXT UNIQUE, nickname TEXT NOT NULL DEFAULT '抖音账号',
          avatar_url TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_verified_at INTEGER
        );
        CREATE TABLE works (
          aweme_id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', author_name TEXT NOT NULL DEFAULT '',
          published_at INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL DEFAULT 0,
          media_type TEXT NOT NULL DEFAULT 'video', is_live INTEGER NOT NULL DEFAULT 0,
          cover_url TEXT, local_cover_path TEXT, status TEXT NOT NULL DEFAULT 'ok', updated_at INTEGER NOT NULL
        );
        CREATE TABLE liked_items (
          account_id TEXT NOT NULL, aweme_id TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0,
          position INTEGER NOT NULL DEFAULT 0, approx_liked_at INTEGER NOT NULL DEFAULT 0,
          liked_at_source TEXT NOT NULL DEFAULT 'published_fallback', first_seen_at INTEGER NOT NULL,
          PRIMARY KEY (account_id, aweme_id)
        );
        CREATE TABLE sync_state (
          account_id TEXT PRIMARY KEY, mode TEXT, status TEXT NOT NULL DEFAULT 'idle',
          tail_cursor TEXT NOT NULL DEFAULT '0', history_done INTEGER NOT NULL DEFAULT 0,
          total_pages_synced INTEGER NOT NULL DEFAULT 0, session_pages INTEGER NOT NULL DEFAULT 0,
          session_new_items INTEGER NOT NULL DEFAULT 0, current_approx_year INTEGER,
          last_sync_at INTEGER, message TEXT, error_code TEXT
        );
        CREATE TABLE preferences (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
        INSERT INTO accounts VALUES ('acc-v1', 'MS4wLjABAAAA_V1', '老用户', NULL, 1700000000, 1700000000, 1700000000);
        INSERT INTO works VALUES ('101', '深夜美食探店 #美食', '大厨老王', 1650000000, 25000, 'video', 0, NULL, NULL, 'ok', 1700000000);
        INSERT INTO liked_items VALUES ('acc-v1', '101', 1, 0, 1650000000, 'cursor_ms', 1700000000);
        PRAGMA user_version = 1;
      `)
      rawDb.close()

      // Open with v2 Store -> triggers safe migration
      const store = new Store(dbFile)
      const existingLikes = store.queryWorks({
        accountId: 'acc-v1',
        scope: 'likes',
        dimension: 'liked'
      })
      expect(existingLikes.total).toBe(1)
      expect(existingLikes.items[0]?.category).toBe('美食')

      // Add newer likes in 2024 + collections + custom folder
      const ts2024 = Math.floor(Date.UTC(2024, 3, 15) / 1000)
      store.saveLikedPage({
        accountId: 'acc-v1',
        scope: 'likes',
        mode: 'head',
        generation: 2,
        startPosition: 0,
        nextCursor: '0',
        hasMore: false,
        sessionPages: 1,
        sessionNewItems: 0,
        currentApproxYear: 2024,
        items: [
          {
            work: {
              awemeId: '102',
              title: '家常菜教程',
              authorName: '大厨老王',
              publishedAt: ts2024,
              durationMs: 90000,
              mediaType: 'video',
              isLive: false,
              coverUrl: null,
              categoryL1: '美食'
            },
            approxLikedAt: ts2024,
            likedAtSource: 'cursor_ms'
          },
          {
            work: {
              awemeId: '103',
              title: '最新AI评测',
              authorName: '科技君',
              publishedAt: ts2024,
              durationMs: 210000,
              mediaType: 'video',
              isLive: false,
              coverUrl: null,
              categoryL1: '科技'
            },
            approxLikedAt: ts2024,
            likedAtSource: 'cursor_ms'
          }
        ]
      })

      store.saveCollectionFolders('acc-v1', [
        { folderId: '701', name: '必学食谱', coverUrl: null, remoteCount: 1 }
      ])
      store.saveCollectionFolderItems({
        accountId: 'acc-v1',
        folderId: '701',
        startPosition: 0,
        items: [
          {
            work: {
              awemeId: '102',
              title: '家常菜教程',
              authorName: '大厨老王',
              publishedAt: ts2024,
              durationMs: 90000,
              mediaType: 'video',
              isLive: false,
              coverUrl: null,
              categoryL1: '美食'
            },
            approxLikedAt: ts2024,
            likedAtSource: 'published_fallback'
          }
        ]
      })

      const folders = store.listCollectionFolders('acc-v1')
      expect(folders).toHaveLength(1)
      expect(folders[0]?.syncedCount).toBe(1)

      const analytics = store.getAnalytics('acc-v1', 'liked')
      expect(analytics.totals.likedCount).toBe(3)
      expect(analytics.totals.collectedCount).toBe(1)
      expect(analytics.totals.uniqueWorksCount).toBe(3)
      expect(analytics.totals.collectionFoldersCount).toBe(1)

      // Yearly trend fills intermediate year 2023 cleanly between 2022 and 2024
      expect(analytics.yearlyTrends).toEqual([
        { year: 2022, likedCount: 1, collectedCount: 0 },
        { year: 2023, likedCount: 0, collectedCount: 0 },
        { year: 2024, likedCount: 2, collectedCount: 1 }
      ])

      // Top creator by likes is 大厨老王 with 2 videos
      expect(analytics.topAuthorsByLikes[0]?.authorName).toBe('大厨老王')
      expect(analytics.topAuthorsByLikes[0]?.likedCount).toBe(2)

      // Categories breakdown matches drill-down queryWorks count
      const foodCat = analytics.categoriesCombined.find((c) => c.category === '美食')
      expect(foodCat?.count).toBe(2)
      const foodQuery = store.queryWorks({
        accountId: 'acc-v1',
        scope: 'likes',
        dimension: 'liked',
        category: '美食'
      })
      expect(foodQuery.total).toBe(2)

      const authorQuery = store.queryWorks({
        accountId: 'acc-v1',
        scope: 'likes',
        dimension: 'liked',
        authorName: '大厨老王'
      })
      expect(authorQuery.total).toBe(2)

      store.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
