import { describe, expect, it, vi } from 'vitest'
import { AuthService } from '../src/main/services/auth-service'
import { Store } from '../src/main/storage/database'
import { AppError } from '../src/shared/errors'

function makeFakeDb(store: Store) {
  return {
    call: async (method: string, ...args: unknown[]) => {
      return (store as unknown as Record<string, (...a: unknown[]) => unknown>)[method]!(...args)
    }
  }
}

describe('AuthService', () => {
  it('binds account identity on first verify and merges duplicate secUid from empty slot', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')

    const ts = Math.floor(Date.UTC(2024, 5, 1) / 1000)
    const purged: string[] = []
    const merged: Array<{ from: string; to: string }> = []
    const onUpdated = vi.fn()

    let currentSecUid = 'MS4wLjABAAAA_USER_ONE_1111'
    let currentNickname = '用户一'

    const auth = new AuthService(
      makeFakeDb(store) as any,
      {
        request: async () => ({
          status_code: 0,
          user: {
            sec_uid: currentSecUid,
            nickname: currentNickname,
            avatar_thumb: { url_list: ['https://p3-pc-sign.douyinpic.com/avatar1.jpg'] }
          }
        }),
        show: async () => {},
        hide: () => {},
        logout: async () => {},
        purgeSession: async (id) => {
          purged.push(id)
        }
      },
      onUpdated,
      {
        onAccountMerged: (from, to) => merged.push({ from, to })
      }
    )

    const verified = await auth.verifyAccount('acc-1')
    expect(verified.secUid).toBe('MS4wLjABAAAA_USER_ONE_1111')
    expect(verified.nickname).toBe('用户一')
    expect(onUpdated).toHaveBeenCalledTimes(1)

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
            awemeId: '7771',
            title: '测试作品',
            authorName: '作者',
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

    // Create a fresh empty slot and verify the same Douyin account -> merges acc-1 into acc-2
    store.createAccount('acc-2')
    currentNickname = '用户一新昵称'
    const mergedAcc = await auth.verifyAccount('acc-2')
    expect(mergedAcc.id).toBe('acc-2')
    expect(mergedAcc.likesCount).toBe(1)
    expect(store.getAccount('acc-1')).toBeNull()
    expect(purged).toEqual(['acc-1'])
    expect(merged).toEqual([{ from: 'acc-1', to: 'acc-2' }])

    store.close()
  })

  it('rejects binding a different secUid onto a populated account and supports clean logout', async () => {
    const store = new Store(':memory:')
    store.createAccount('acc-1')
    store.bindAccountIdentity('acc-1', {
      secUid: 'MS4wLjABAAAA_USER_ONE_1111',
      nickname: '大号',
      avatarUrl: null
    })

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
            awemeId: '8881',
            title: '大号作品',
            authorName: '作者',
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

    const loggedOutIds: string[] = []
    const auth = new AuthService(
      makeFakeDb(store) as any,
      {
        request: async () => ({
          status_code: 0,
          user: {
            sec_uid: 'MS4wLjABAAAA_USER_TWO_2222',
            nickname: '小号'
          }
        }),
        show: async () => {},
        hide: () => {},
        logout: async (id) => {
          loggedOutIds.push(id)
        },
        purgeSession: async () => {}
      },
      () => {}
    )

    let caught: unknown
    try {
      await auth.verifyAccount('acc-1')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(AppError)
    expect((caught as AppError).code).toBe('AUTH_REQUIRED')
    expect((caught as AppError).message).toContain('不一致')
    expect(store.getAccount('acc-1')?.secUid).toBe('MS4wLjABAAAA_USER_ONE_1111')
    expect(store.getAccount('acc-1')?.likesCount).toBe(1)

    await auth.logoutAccount('acc-1')
    expect(loggedOutIds).toEqual(['acc-1'])
    const afterLogout = store.getAccount('acc-1')!
    expect(afterLogout.secUid).toBe('MS4wLjABAAAA_USER_ONE_1111')
    expect(afterLogout.lastVerifiedAt).toBeNull()
    expect(afterLogout.likesCount).toBe(1)

    store.close()
  })
})
