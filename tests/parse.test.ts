import { describe, expect, it } from 'vitest'
import {
  parseActionResponse,
  parseCollectFoldersPage,
  parseCollectionPage,
  parseIdentity,
  parseLikedPage,
  parseMediaDetail,
  parsePostsPage,
  parseResponse,
  safeMediaUrl
} from '../src/main/douyin/parse'
import { AppError } from '../src/shared/errors'

describe('Douyin parser', () => {
  it('preserves 64-bit aweme_id strings without precision loss', () => {
    const rawBody =
      '{"status_code":0,"has_more":1,"max_cursor":1700000000000,"aweme_list":[{"aweme_id":7345678901234567899,"desc":"旧时光视频","create_time":1610000000,"author":{"nickname":"测试作者"},"video":{"duration":15000,"cover":{"url_list":["https://p3-pc-sign.douyinpic.com/cover.jpg"]}}}]}'
    const data = parseResponse(rawBody, 200, { operation: 'likes' })
    const page = parseLikedPage(data)

    expect(page.hasMore).toBe(true)
    expect(page.cursor).toBe('1700000000000')
    expect(page.items).toHaveLength(1)
    expect(page.items[0]?.awemeId).toBe('7345678901234567899')
    expect(page.items[0]?.authorName).toBe('测试作者')
    expect(page.items[0]?.mediaType).toBe('video')
  })

  it('validates media CDN URLs strictly', () => {
    expect(safeMediaUrl('https://v26-web.douyinvod.com/video.mp4')).toBe(
      'https://v26-web.douyinvod.com/video.mp4'
    )
    expect(safeMediaUrl('http://v26-web.douyinvod.com/video.mp4')).toBeNull()
    expect(safeMediaUrl('https://evil.example.com/video.mp4')).toBeNull()
    expect(safeMediaUrl('https://user:pass@douyin.com/video.mp4')).toBeNull()
  })

  it('classifies HTTP, HTML challenge, risk control, and bare envelope responses', () => {
    expect(() => parseResponse('', 401, { operation: 'likes' })).toThrowError(AppError)
    try {
      parseResponse('', 401, { operation: 'likes' })
    } catch (e) {
      expect((e as AppError).code).toBe('AUTH_REQUIRED')
    }

    try {
      parseResponse('<!doctype html><html>captcha</html>', 200, { operation: 'likes' })
    } catch (e) {
      expect((e as AppError).code).toBe('VERIFICATION_REQUIRED')
    }

    try {
      parseResponse('{"status_code":0}', 200, { operation: 'likes' })
    } catch (e) {
      expect((e as AppError).code).toBe('UPSTREAM_RISK_CONTROL')
    }

    try {
      parseResponse('{"status_code":2154,"status_msg":"limit"}', 200, { operation: 'likes' })
    } catch (e) {
      expect((e as AppError).code).toBe('UPSTREAM_RISK_CONTROL')
    }
  })

  it('parses identity and rejects invalid sec_uid', () => {
    const ok = parseIdentity({
      user: {
        sec_uid: 'MS4wLjABAAAA1234567890abcdef',
        nickname: '张三',
        avatar_thumb: { url_list: ['https://p3-pc-sign.douyinpic.com/avatar.jpg'] }
      }
    })
    expect(ok.secUid).toBe('MS4wLjABAAAA1234567890abcdef')
    expect(ok.nickname).toBe('张三')

    expect(() => parseIdentity({ user: {} })).toThrowError(AppError)
  })

  it('prioritizes H.264 video URLs over HEVC and handles gallery & unavailable filter_detail', () => {
    const detail = parseMediaDetail(
      {
        status_code: 0,
        aweme_detail: {
          aweme_id: '7345678901234567899',
          desc: '测试视频',
          create_time: 1650000000,
          author: { nickname: '作者A' },
          video: {
            play_addr_h264: { url_list: ['https://v3-web.douyinvod.com/h264.mp4'] },
            bit_rate: [
              { gear_name: 'normal_bytevc1_720', play_addr: { url_list: ['https://v3-web.douyinvod.com/hevc.mp4'] } },
              { gear_name: 'normal_h264_720', play_addr: { url_list: ['https://v3-web.douyinvod.com/h264_720.mp4'] } }
            ],
            play_addr: { url_list: ['https://v3-web.douyinvod.com/fallback.mp4'] }
          }
        }
      },
      '7345678901234567899'
    )

    expect(detail.videos).toEqual([
      'https://v3-web.douyinvod.com/h264.mp4',
      'https://v3-web.douyinvod.com/h264_720.mp4',
      'https://v3-web.douyinvod.com/fallback.mp4'
    ])

    try {
      parseMediaDetail(
        {
          status_code: 0,
          aweme_detail: null,
          filter_detail: { aweme_id: '7345678901234567899', filter_reason: 'status_self_see' }
        },
        '7345678901234567899'
      )
      expect.fail('Should throw CONTENT_UNAVAILABLE')
    } catch (e) {
      expect((e as AppError).code).toBe('CONTENT_UNAVAILABLE')
    }
  })

  it('extracts video_tag, text_extra hashtags, collection pages, folders, and mutation envelopes', () => {
    const rawCol = JSON.stringify({
      status_code: 0,
      has_more: 1,
      cursor: 20,
      aweme_list: [
        {
          aweme_id: '7399999999999999999',
          desc: '手工拉面太香了 #美食探店',
          create_time: 1710000000,
          author: {
            nickname: '吃货博主',
            sec_uid: 'MS4wLjABAAAA_AUTHOR_1',
            avatar_thumb: { url_list: ['https://p3-pc-sign.douyinpic.com/a.jpg'] }
          },
          video_tag: [
            { tag_id: 2001, tag_name: '美食', level: 1 },
            { tag_id: 2001001, tag_name: '美食探店', level: 2 }
          ],
          text_extra: [{ hashtag_name: '手工拉面' }],
          video: { duration: 42000 }
        }
      ]
    })
    const parsedCol = parseCollectionPage(parseResponse(rawCol, 200, { operation: 'collections' }))
    expect(parsedCol.hasMore).toBe(true)
    expect(parsedCol.cursor).toBe('20')
    expect(parsedCol.items[0]?.categoryL1).toBe('美食')
    expect(parsedCol.items[0]?.categoryL2).toBe('美食探店')
    expect(parsedCol.items[0]?.hashtags).toEqual(['手工拉面', '美食探店'])
    expect(parsedCol.items[0]?.authorAvatarUrl).toBe('https://p3-pc-sign.douyinpic.com/a.jpg')

    const foldersRes = parseCollectFoldersPage(
      parseResponse(
        JSON.stringify({
          status_code: 0,
          has_more: false,
          cursor: 0,
          total_number: 1,
          collects_list: [
            {
              collects_id_str: '7123456789012345678',
              collects_name: '宝藏食谱',
              total_number: 12,
              cover: { url_list: ['https://p3-pc-sign.douyinpic.com/folder.jpg'] }
            }
          ]
        }),
        200,
        { operation: 'collectFolders' }
      )
    )
    expect(foldersRes.hasMore).toBe(false)
    expect(foldersRes.folders).toHaveLength(1)
    expect(foldersRes.folders[0]?.name).toBe('宝藏食谱')
    expect(foldersRes.folders[0]?.remoteCount).toBe(12)

    // Empty collects_list=null should parse cleanly
    const emptyFolders = parseCollectFoldersPage(
      parseResponse(
        JSON.stringify({ status_code: 0, has_more: false, cursor: 0, collects_list: null }),
        200,
        { operation: 'collectFolders' }
      )
    )
    expect(emptyFolders.folders).toEqual([])

    // Unlike / uncollect return minimal status_code=0 envelope which must be accepted
    const unlikeData = parseResponse('{"status_code":0,"status_msg":""}', 200, {
      operation: 'unlike'
    })
    expect(parseActionResponse(unlikeData, 'unlike')).toEqual({ ok: true })

    // status_code=8 on unlike must classify as AUTH_REQUIRED
    expect(() =>
      parseResponse('{"status_code":8,"status_msg":"user not login"}', 200, { operation: 'unlike' })
    ).toThrowError(AppError)
  })

  it('parses user identity profile stats and posts pages with bigint-string statistics', () => {
    const identity = parseIdentity({
      user: {
        sec_uid: 'MS4wLjABAAAA_CREATOR_01',
        nickname: '创作者小王',
        avatar_thumb: { url_list: ['https://p3-pc-sign.douyinpic.com/avatar.jpg'] },
        follower_count: '128000',
        following_count: 95,
        total_favorited: '2500000',
        aweme_count: 42
      }
    })
    expect(identity.followerCount).toBe(128000)
    expect(identity.followingCount).toBe(95)
    expect(identity.totalFavorited).toBe(2500000)
    expect(identity.awemeCount).toBe(42)

    const rawPosts =
      '{"status_code":0,"has_more":1,"max_cursor":1715000000000,"aweme_list":[{"aweme_id":7400000000000000123,"desc":"我的第一个Vlog #日常","create_time":1715000000,"is_top":1,"status":{"private_status":2},"author":{"nickname":"创作者小王"},"video":{"duration":45000,"cover":{"url_list":["https://p3-pc-sign.douyinpic.com/post.jpg"]}},"statistics":{"digg_count":1520,"comment_count":"88","collect_count":310,"share_count":45,"play_count":28000,"download_count":12}}]}'
    const postsRes = parsePostsPage(parseResponse(rawPosts, 200, { operation: 'posts' }))
    expect(postsRes.hasMore).toBe(true)
    expect(postsRes.cursor).toBe('1715000000000')
    expect(postsRes.items).toHaveLength(1)
    expect(postsRes.items[0]?.awemeId).toBe('7400000000000000123')
    expect(postsRes.items[0]?.isTop).toBe(true)
    expect(postsRes.items[0]?.privateStatus).toBe(2)
    expect(postsRes.items[0]?.metrics).toEqual({
      diggCount: 1520,
      commentCount: 88,
      collectCount: 310,
      shareCount: 45,
      playCount: 28000,
      downloadCount: 12
    })

    const emptyPosts = parsePostsPage(
      parseResponse(JSON.stringify({ status_code: 0, has_more: 0, max_cursor: 0, aweme_list: null }), 200, {
        operation: 'posts'
      })
    )
    expect(emptyPosts.items).toEqual([])
    expect(emptyPosts.hasMore).toBe(false)
  })
})
