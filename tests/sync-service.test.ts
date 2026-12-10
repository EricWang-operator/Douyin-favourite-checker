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
})
