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
})
