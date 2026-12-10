import { describe, expect, it } from 'vitest'
import { BatchActionService } from '../src/main/services/batch-action-service'
import { Store } from '../src/main/storage/database'
import { AppError } from '../src/shared/errors'
import type { BatchActionState } from '../src/shared/contracts'

const FAST_BATCH_TIMING = {
  minIntervalMs: 1,
  maxIntervalMs: 1,
  cooldownEvery: 50,
  cooldownMs: 1,
  retryBaseMs: 1
}

function makeFakeDb(store: Store) {
  return {
    call: async (method: string, ...args: unknown[]) => {
      return (store as unknown as Record<string, (...a: unknown[]) => unknown>)[method]!(...args)
    }
  }
}

describe('BatchActionService', () => {
  it('batch-unlikes videos, removes them locally, and preserves works still in collections', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')

    const ts = Math.floor(Date.UTC(2024, 5, 1) / 1000)
    store.saveLikedPage({
      accountId: 'acc-1',
      scope: 'likes',
      mode: 'history',
      generation: 0,
      startPosition: 0,
      nextCursor: '0',
      hasMore: false,
      sessionPages: 1,
      sessionNewItems: 0,
      currentApproxYear: 2024,
      items: [
        {
          work: {
            awemeId: '5001',
            title: '仅点赞作品',
            authorName: '作者A',
            publishedAt: ts,
            durationMs: 10000,
            mediaType: 'video',
            isLive: false,
            coverUrl: null
          },
          approxLikedAt: ts,
          likedAtSource: 'cursor_ms'
        },
        {
          work: {
            awemeId: '5002',
            title: '既点赞又收藏作品',
            authorName: '作者B',
            publishedAt: ts,
            durationMs: 10000,
            mediaType: 'video',
            isLive: false,
            coverUrl: null
          },
          approxLikedAt: ts,
          likedAtSource: 'cursor_ms'
        }
      ]
    })

    store.saveLikedPage({
      accountId: 'acc-1',
      scope: 'collections',
      mode: 'history',
      generation: 0,
      startPosition: 0,
      nextCursor: '0',
      hasMore: false,
      sessionPages: 1,
      sessionNewItems: 0,
      currentApproxYear: 2024,
      items: [
        {
          work: {
            awemeId: '5002',
            title: '既点赞又收藏作品',
            authorName: '作者B',
            publishedAt: ts,
            durationMs: 10000,
            mediaType: 'video',
            isLive: false,
            coverUrl: null
          },
          approxLikedAt: ts,
          likedAtSource: 'published_fallback'
        }
      ]
    })

    store.setLocalCover('5001', '5001.jpg')
    store.setLocalCover('5002', '5002.jpg')

    const calledOps: Array<{ op: string; id: string; csrf?: boolean }> = []
    const removedCovers: string[] = []
    let latestState = null as BatchActionState | null

    const service = new BatchActionService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async (_acc, op, _params, opts) => {
          calledOps.push({ op, id: opts?.body?.aweme_id ?? '', csrf: opts?.csrf })
          return { status_code: 0 }
        },
        cancel: () => {}
      },
      onCoversRemoved: (files) => removedCovers.push(...files),
      onStateChanged: (s) => {
        latestState = s
      },
      timing: FAST_BATCH_TIMING
    })

    await service.startRemove({
      accountId: 'acc-1',
      scope: 'likes',
      awemeIds: ['5001', '5002']
    })

    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 5))
    }

    expect(calledOps).toEqual([
      { op: 'unlike', id: '5001', csrf: true },
      { op: 'unlike', id: '5002', csrf: true }
    ])
    expect(latestState?.status).toBe('completed')
    expect(latestState?.succeeded).toBe(2)
    expect(latestState?.failed).toBe(0)

    // Likes removed, 5001 cover orphaned, 5002 still referenced by collections so cover kept!
    expect(store.queryWorks({ accountId: 'acc-1', scope: 'likes', dimension: 'liked' }).total).toBe(0)
    expect(
      store.queryWorks({ accountId: 'acc-1', scope: 'collections', dimension: 'liked' }).total
    ).toBe(1)
    expect(removedCovers).toEqual(['5001.jpg'])

    store.close()
  })

  it('pauses batch uncollect cleanly when verification is required and keeps completed removals', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    const ts = Math.floor(Date.UTC(2024, 6, 1) / 1000)

    store.saveCollectionFolders('acc-1', [
      { folderId: '9001', name: '干货合集', coverUrl: null, remoteCount: 2 }
    ])
    store.saveCollectionFolderItems({
      accountId: 'acc-1',
      folderId: '9001',
      startPosition: 0,
      items: [
        {
          work: {
            awemeId: '6001',
            title: '收藏1',
            authorName: '作者1',
            publishedAt: ts,
            durationMs: 20000,
            mediaType: 'video',
            isLive: false,
            coverUrl: null
          },
          approxLikedAt: ts,
          likedAtSource: 'published_fallback'
        },
        {
          work: {
            awemeId: '6002',
            title: '收藏2',
            authorName: '作者2',
            publishedAt: ts,
            durationMs: 20000,
            mediaType: 'video',
            isLive: false,
            coverUrl: null
          },
          approxLikedAt: ts,
          likedAtSource: 'published_fallback'
        }
      ]
    })

    let calls = 0
    let latestState = null as BatchActionState | null
    const service = new BatchActionService({
      db: makeFakeDb(store) as any,
      engine: {
        request: async (_acc, op) => {
          expect(op).toBe('uncollect')
          calls++
          if (calls === 1) return { status_code: 0 }
          throw new AppError('VERIFICATION_REQUIRED', '请完成滑块验证')
        },
        cancel: () => {}
      },
      onStateChanged: (s) => {
        latestState = s
      },
      timing: FAST_BATCH_TIMING
    })

    await service.startRemove({
      accountId: 'acc-1',
      scope: 'collections',
      awemeIds: ['6001', '6002']
    })
    while (service.isRunning()) {
      await new Promise((r) => setTimeout(r, 5))
    }

    expect(latestState?.status).toBe('paused')
    expect(latestState?.succeeded).toBe(1)
    expect(latestState?.failed).toBe(1)
    expect(latestState?.attentionRequired).toBe('verification')
    expect(latestState?.failedItems.map((f) => f.awemeId)).toEqual(['6002'])

    // 6001 removed from both collected_items and folder; 6002 still present
    expect(
      store.queryWorks({
        accountId: 'acc-1',
        scope: 'collections',
        folderId: '9001',
        dimension: 'liked'
      }).items.map((w) => w.awemeId)
    ).toEqual(['6002'])

    store.close()
  })
})
