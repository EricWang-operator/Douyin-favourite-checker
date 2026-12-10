import { describe, expect, it } from 'vitest'
import { Store } from '../src/main/storage/database'
import { SYNC_SPEED_PRESETS, SyncService } from '../src/main/services/sync-service'
import { AppError } from '../src/shared/errors'
import type { SyncState } from '../src/shared/contracts'

const FAST_TIMING = {
  pageSize: 18,
  minIntervalMs: 1,
  maxIntervalMs: 1,
  cooldownMs: 1,
  pagesPerSegment: 50,
  retryBaseMs: 1
}

function makeFakeDb(store: Store) {
  return {
    call: async (method: string, ...args: unknown[]) => {
      return (store as unknown as Record<string, (...a: unknown[]) => unknown>)[method]!(...args)
    }
  }
}

describe('SyncService', () => {
  it('syncs multi-page history with double end-of-list confirmation and incremental head sync', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    store.updateAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_SYNC_TEST',
      nickname: '测试',
      avatarUrl: null
    })

    let likesCalls = 0
    const pages: Record<string, any>[] = [
      {
        status_code: 0,
        has_more: 1,
        max_cursor: '1700000000000',
        aweme_list: [
          {
            aweme_id: '2001',
            desc: '作品1',
            create_time: 1700000000,
            author: { nickname: '作者1' },
            video: { cover: { url_list: ['https://p3-pc-sign.douyinpic.com/1.jpg'] } }
          }
        ]
      },
      {
        status_code: 0,
        has_more: 0,
        max_cursor: '1650000000000',
        aweme_list: [
          {
            aweme_id: '2002',
            desc: '作品2',
            create_time: 1650000000,
            author: { nickname: '作者2' },
            video: { cover: { url_list: ['https://p3-pc-sign.douyinpic.com/2.jpg'] } }
          }
        ]
      },
      // Second confirmation call at same cursor
      {
        status_code: 0,
        has_more: 0,
        max_cursor: '1650000000000',
        aweme_list: [
          {
            aweme_id: '2002',
            desc: '作品2',
            create_time: 1650000000,
            author: { nickname: '作者2' },
            video: { cover: { url_list: ['https://p3-pc-sign.douyinpic.com/2.jpg'] } }
          }
        ]
      }
    ]

    const observedStates: SyncState[] = []
    const service = new SyncService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async (_acc, op) => {
          if (op === 'likes') {
            const resp = pages[Math.min(likesCalls, pages.length - 1)]!
            likesCalls++
            return resp
          }
          return {}
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: (s) => observedStates.push(s),
      timing: FAST_TIMING
    })

    await service.start('acc-1', 'history')
    // Wait for background runLoop to finish
    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }

    const finalState = store.getSyncState('acc-1')
    expect(finalState.status).toBe('completed')
    expect(finalState.historyDone).toBe(true)
    expect(finalState.totalItems).toBe(2)
    expect(likesCalls).toBe(3) // 2 pages + 1 double-confirmation of has_more=0

    // Now test head sync stops on overlap
    let headCalls = 0
    const headService = new SyncService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async () => {
          headCalls++
          return {
            status_code: 0,
            has_more: 1,
            max_cursor: '1750000000000',
            aweme_list: [
              {
                aweme_id: '2001',
                desc: '作品1',
                create_time: 1700000000,
                author: { nickname: '作者1' },
                video: {}
              }
            ]
          }
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: () => {},
      timing: FAST_TIMING
    })

    await headService.start('acc-1', 'head')
    while (headService.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(headCalls).toBe(1)
    expect(store.getSyncState('acc-1').status).toBe('completed')
    store.close()
  })

  it('pauses without losing tailCursor when verification is required', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    store.updateAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_SYNC_TEST',
      nickname: '测试',
      avatarUrl: null
    })

    let call = 0
    let lastEmitted = null as SyncState | null
    const service = new SyncService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async () => {
          call++
          if (call === 1) {
            return {
              status_code: 0,
              has_more: 1,
              max_cursor: '1680000000000',
              aweme_list: [
                {
                  aweme_id: '3001',
                  desc: '作品3001',
                  create_time: 1680000000,
                  author: { nickname: '作者' },
                  video: {}
                }
              ]
            }
          }
          throw new AppError('VERIFICATION_REQUIRED', '需要完成滑块验证')
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: (s) => {
        lastEmitted = s
      },
      timing: FAST_TIMING
    })

    await service.start('acc-1', 'history')
    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }

    const state = store.getSyncState('acc-1')
    expect(state.status).toBe('paused')
    expect(state.tailCursor).toBe('1680000000000')
    expect(state.errorCode).toBe('VERIFICATION_REQUIRED')
    expect(lastEmitted?.attentionRequired).toBe('verification')
    store.close()
  })

  it('uses speed preset pageSize and retries automatically with adaptive backoff on RATE_LIMITED', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    store.updateAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_RATE_TEST',
      nickname: '测试',
      avatarUrl: null
    })

    let calls = 0
    const seenCounts: string[] = []
    const runningEvents: boolean[] = []

    const service = new SyncService({
      db: makeFakeDb(store) as any,
      getSpeed: () => 'fast',
      onRunningChanged: (running) => runningEvents.push(running),
      engine: {
        request: async (_acc, _op, params) => {
          calls++
          if (params?.count) seenCounts.push(params.count)
          if (calls === 1) {
            throw new AppError('RATE_LIMITED', '限流')
          }
          return {
            status_code: 0,
            has_more: 0,
            max_cursor: '1650000000000',
            aweme_list: [
              {
                aweme_id: '4001',
                desc: '恢复作品',
                create_time: 1650000000,
                author: { nickname: '作者' },
                video: {}
              }
            ]
          }
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: () => {},
      timing: { ...FAST_TIMING, pageSize: SYNC_SPEED_PRESETS.fast.pageSize }
    })

    await service.start('acc-1', 'head')
    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }

    expect(calls).toBe(2)
    expect(seenCounts).toEqual(['36', '36'])
    expect(runningEvents).toEqual([true, false])
    expect(store.getSyncState('acc-1').status).toBe('completed')
    expect(store.getSyncState('acc-1').totalItems).toBe(1)
    store.close()
  })

  it('syncs collections list along with custom collection folders and folder videos', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    store.updateAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_COL_TEST',
      nickname: '收藏测试',
      avatarUrl: null
    })

    const opsSeen: string[] = []
    let colCalls = 0
    const service = new SyncService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async (_acc, op) => {
          opsSeen.push(op)
          if (op === 'collectFolders') {
            return {
              status_code: 0,
              has_more: false,
              cursor: 0,
              collects_list: [
                {
                  collects_id_str: '88001',
                  collects_name: '稍后再看',
                  total_number: 1
                }
              ]
            }
          }
          if (op === 'collections') {
            colCalls++
            return {
              status_code: 0,
              has_more: 0,
              cursor: 1,
              aweme_list: [
                {
                  aweme_id: '7001',
                  desc: '收藏视频1 #科技数码',
                  create_time: 1715000000,
                  author: { nickname: '数码达人' },
                  video_tag: [{ tag_name: '科技', level: 1 }],
                  video: { duration: 30000 }
                }
              ]
            }
          }
          if (op === 'collectFolderVideos') {
            return {
              status_code: 0,
              has_more: 0,
              cursor: 1,
              aweme_list: [
                {
                  aweme_id: '7001',
                  desc: '收藏视频1 #科技数码',
                  create_time: 1715000000,
                  author: { nickname: '数码达人' },
                  video_tag: [{ tag_name: '科技', level: 1 }],
                  video: { duration: 30000 }
                }
              ]
            }
          }
          return {}
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: () => {},
      timing: FAST_TIMING
    })

    await service.start('acc-1', 'history', 'collections')
    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }

    const colState = store.getSyncState('acc-1', 'collections')
    expect(colState.status).toBe('completed')
    expect(colState.historyDone).toBe(true)
    expect(colState.totalItems).toBe(1)
    expect(colCalls).toBe(2) // 1 page + 1 double end-of-list confirmation
    expect(opsSeen).toContain('collectFolders')
    expect(opsSeen).toContain('collections')
    expect(opsSeen).toContain('collectFolderVideos')

    const folders = store.listCollectionFolders('acc-1')
    expect(folders).toHaveLength(1)
    expect(folders[0]?.name).toBe('稍后再看')
    expect(folders[0]?.syncedCount).toBe(1)

    const folderWorks = store.queryWorks({
      accountId: 'acc-1',
      scope: 'collections',
      folderId: '88001',
      dimension: 'liked'
    })
    expect(folderWorks.total).toBe(1)
    expect(folderWorks.items[0]?.awemeId).toBe('7001')

    store.close()
  })

  it('syncs published posts in history and head mode and refreshes engagement metrics', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    store.updateAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_POSTS_TEST',
      nickname: '创作者',
      avatarUrl: null
    })

    let postsCalls = 0
    const service = new SyncService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async (_acc, op) => {
          if (op === 'self') {
            return {
              status_code: 0,
              user: {
                sec_uid: 'MS4wLjABAAAA_POSTS_TEST',
                nickname: '创作者',
                follower_count: 8888,
                following_count: 66,
                total_favorited: 12000,
                aweme_count: 1
              }
            }
          }
          if (op === 'posts') {
            postsCalls++
            return {
              status_code: 0,
              has_more: 0,
              max_cursor: '0',
              aweme_list: [
                {
                  aweme_id: '8101',
                  desc: '我发布的视频 #Vlog',
                  create_time: 1716000000,
                  is_top: 1,
                  status: { private_status: 0 },
                  author: { nickname: '创作者' },
                  video: { duration: 25000 },
                  statistics: {
                    digg_count: 300,
                    comment_count: 20,
                    collect_count: 40,
                    share_count: 10,
                    play_count: 5000,
                    download_count: 2
                  }
                }
              ]
            }
          }
          return {}
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: () => {},
      timing: FAST_TIMING
    })

    await service.start('acc-1', 'history', 'posts')
    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }

    const postState = store.getSyncState('acc-1', 'posts')
    expect(postState.status).toBe('completed')
    expect(postState.historyDone).toBe(true)
    expect(postState.totalItems).toBe(1)
    expect(postsCalls).toBe(2) // 1 page + 1 double end-of-list confirmation
    expect(store.getAccount('acc-1')?.followerCount).toBe(8888)
    expect(store.getPublishedAnalytics('acc-1').totals.totalDiggs).toBe(300)

    // Head sync refreshes updated engagement metrics on existing post
    const headService = new SyncService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async (_acc, op) => {
          if (op === 'self') {
            return {
              status_code: 0,
              user: { sec_uid: 'MS4wLjABAAAA_POSTS_TEST', nickname: '创作者', follower_count: 9000 }
            }
          }
          return {
            status_code: 0,
            has_more: 0,
            max_cursor: '0',
            aweme_list: [
              {
                aweme_id: '8101',
                desc: '我发布的视频 #Vlog',
                create_time: 1716000000,
                author: { nickname: '创作者' },
                video: { duration: 25000 },
                statistics: {
                  digg_count: 520,
                  comment_count: 35,
                  collect_count: 75,
                  share_count: 18,
                  play_count: 8000,
                  download_count: 4
                }
              }
            ]
          }
        },
        cancel: () => {},
        release: () => {},
        getStatus: () => 'ready'
      },
      onStateChanged: () => {},
      timing: FAST_TIMING
    })

    await headService.start('acc-1', 'head', 'posts')
    while (headService.isRunning()) {
      await new Promise((r) => setTimeout(r, 10))
    }
    expect(store.getAccount('acc-1')?.followerCount).toBe(9000)
    expect(store.getPublishedAnalytics('acc-1').totals.totalDiggs).toBe(520)

    store.close()
  })
})
