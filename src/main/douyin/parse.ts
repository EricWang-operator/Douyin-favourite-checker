import JSONbigFactory from 'json-bigint'
import { extractHashtagsFromText } from '../../shared/categories'
import type { MediaDetail, MediaImage, WorkRecord } from '../../shared/contracts'
import { AppError } from '../../shared/errors'
import type { Operation } from './page-request'

const JSONbig = JSONbigFactory({
  storeAsString: true,
  protoAction: 'error',
  constructorAction: 'error'
})

type Obj = Record<string, any>

export const MEDIA_CDN_HOSTS = [
  'douyin.com',
  'douyinpic.com',
  'douyincdn.com',
  'douyinstatic.com',
  'douyinvod.com',
  'byteimg.com',
  'ibytedtos.com',
  'bytecdn.cn',
  'bytedance.com',
  'bytedance.net',
  'pstatp.com',
  'snssdk.com',
  'bytegoofy.com'
] as const

const RISK_CODES = new Set(['8', '2154', '2156', '10000', '10001'])
const ENVELOPE_KEYS = new Set(['status_code', 'status_msg', 'message', 'extra', 'log_pb', 'logid', 'log_id'])
const BARE_ENVELOPE_OPS = new Set<Operation>([
  'likes',
  'posts',
  'detail',
  'collections',
  'collectFolders',
  'collectFolderVideos'
])

export interface ParsedCollectionFolder {
  folderId: string
  name: string
  coverUrl: string | null
  remoteCount: number
}

export function safeMediaUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 16_384) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    return MEDIA_CDN_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))
      ? url.href
      : null
  } catch {
    return null
  }
}

function asObj(value: unknown): Obj {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {}
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function urls(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(safeMediaUrl).filter((u): u is string => !!u))]
}

function firstUrl(value: unknown): string | null {
  return urls(value)[0] ?? null
}

function nonempty(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0
  if (value && typeof value === 'object') return Object.keys(value).length > 0
  return !!value
}

function nonNegInt(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed)
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0
    }
  }
  return 0
}

function optionalNonNegInt(value: unknown): number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed)
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
    }
  }
  return null
}

export function numericId(value: unknown): string {
  const id =
    typeof value === 'string'
      ? value
      : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
        ? String(value)
        : ''
  if (!/^\d{1,30}$/.test(id)) {
    throw new AppError('INVALID_RESPONSE', '平台返回了无效的作品标识或分页游标')
  }
  return id
}

function pageCursor(value: unknown, hasMore: boolean): string {
  const cursor = numericId(value ?? (hasMore ? undefined : '0'))
  if (hasMore && /^0+$/.test(cursor)) {
    throw new AppError('INVALID_RESPONSE', '仍有更多记录但分页游标已归零，已保留断点')
  }
  return cursor
}

export function assertBusinessResponse(
  data: Obj,
  context: { operation?: Operation; workId?: string } = {}
): void {
  const code = data.status_code == null ? null : String(data.status_code)
  const msgText = String(data.status_msg ?? data.message ?? '')

  if (
    ['captcha', 'verify_page', 'verify_center_decision_conf'].some((key) => nonempty(data[key])) ||
    (code !== null &&
      code !== '0' &&
      /滑块|安全验证|验证码|captcha|verification required/i.test(msgText))
  ) {
    throw new AppError(
      'VERIFICATION_REQUIRED',
      '平台要求完成安全验证，请在抖音窗口通过验证后继续。',
      'envelope.verification'
    )
  }

  if (
    (code === '2053' || code === '2149') &&
    (context.operation === 'detail' || context.operation === 'unlike' || context.operation === 'uncollect')
  ) {
    throw new AppError('CONTENT_UNAVAILABLE', '该作品当前不可访问（可能已删除或转为私密）。', `envelope.${code}`)
  }

  if (code === '8' && (context.operation === 'unlike' || context.operation === 'uncollect')) {
    throw new AppError('AUTH_REQUIRED', '登录态已失效，请在抖音窗口重新登录后再操作。', 'envelope.8')
  }

  if (RISK_CODES.has(code ?? '') && context.operation !== 'self') {
    throw new AppError(
      'UPSTREAM_RISK_CONTROL',
      '平台暂时限制了接口操作（风控），已保留当前进度，请稍候或打开抖音窗口核验。',
      'envelope.risk_code'
    )
  }

  if (code !== null && code !== '0') {
    throw new AppError(
      'AUTH_REQUIRED',
      msgText ? `接口拒绝了当前请求（${msgText}），请检查抖音登录状态或验证。` : '接口拒绝了当前请求，请检查抖音登录状态或验证。',
      'envelope.rejected'
    )
  }

  const keys = Object.keys(data)
  if (
    context.operation &&
    BARE_ENVELOPE_OPS.has(context.operation) &&
    keys.length > 0 &&
    keys.every((k) => ENVELOPE_KEYS.has(k))
  ) {
    throw new AppError(
      'UPSTREAM_RISK_CONTROL',
      '平台仅返回状态信封而无业务数据，可能触发限流或风控，已暂停并保留断点。',
      'payload.bare_envelope'
    )
  }
}

export function assertDetailResponse(data: Obj, workId: string): void {
  assertBusinessResponse(data, { operation: 'detail', workId })
  const detail = asObj(data.aweme_detail)
  if (Object.keys(detail).length > 0) {
    if (numericId(detail.aweme_id) !== workId) {
      throw new AppError('UPSTREAM_CHANGED', '返回的作品详情 ID 与请求目标不一致', 'payload.target_mismatch')
    }
    return
  }

  const filter = asObj(data.filter_detail)
  if (Object.keys(filter).length > 0) {
    const reason = filter.filter_reason
    throw new AppError(
      'CONTENT_UNAVAILABLE',
      reason === 'status_self_see' ? '该作品已被作者设为仅自己可见。' : '该作品已失效或不可访问。',
      'payload.filter_detail'
    )
  }

  throw new AppError('UPSTREAM_RISK_CONTROL', '无法读取作品详情，可能触发了临时限制。', 'payload.empty_detail')
}

export function parseResponse(
  body: string,
  status: number,
  context: { operation?: Operation; workId?: string } = {}
): Obj {
  if (body.length > 16 * 1024 * 1024) {
    throw new AppError('INVALID_RESPONSE', '接口响应过大，已停止处理', 'body.oversized')
  }
  if (status === 401 || status === 403) {
    throw new AppError('AUTH_REQUIRED', '登录态已失效或需要验证，请打开抖音窗口处理。', 'http.auth')
  }
  if (status === 429) {
    throw new AppError('RATE_LIMITED', '请求过于频繁，触发平台限流，请稍后再试。', 'http.rate_limit')
  }
  if (status < 200 || status >= 300) {
    throw new AppError('NETWORK_ERROR', `平台请求失败（HTTP ${status}）`, 'http.error')
  }
  if (/<(?:html|!doctype)/i.test(body.slice(0, 500))) {
    throw new AppError(
      'VERIFICATION_REQUIRED',
      '接口返回了网页而非数据，请在抖音窗口检查登录或安全验证。',
      'body.html'
    )
  }
  if (!body.trim()) {
    const isRiskLike =
      context.operation === 'detail' ||
      context.operation === 'unlike' ||
      context.operation === 'uncollect'
    throw new AppError(
      isRiskLike ? 'UPSTREAM_RISK_CONTROL' : 'EMPTY_RESPONSE',
      '平台返回空响应，当前操作未完成。',
      'body.empty'
    )
  }

  let decoded: unknown
  try {
    decoded = JSONbig.parse(body)
  } catch {
    throw new AppError('INVALID_RESPONSE', '接口未能返回有效 JSON，当前断点未推进。', 'body.invalid_json')
  }

  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    throw new AppError('UPSTREAM_CHANGED', '接口顶层响应结构异常', 'payload.invalid_type')
  }

  const data = decoded as Obj
  if (!Object.keys(data).length) {
    const isRiskLike =
      context.operation === 'detail' ||
      context.operation === 'unlike' ||
      context.operation === 'uncollect'
    throw new AppError(
      isRiskLike ? 'UPSTREAM_RISK_CONTROL' : 'EMPTY_RESPONSE',
      '平台返回空对象响应，进度未推进。',
      'payload.empty_object'
    )
  }

  assertBusinessResponse(data, context)
  if (context.operation === 'detail' && context.workId) {
    assertDetailResponse(data, context.workId)
  }
  return data
}

export function parseIdentity(data: Obj): {
  secUid: string
  nickname: string
  avatarUrl: string | null
  followerCount: number | null
  followingCount: number | null
  totalFavorited: number | null
  awemeCount: number | null
} {
  const user = asObj(data.user)
  if (typeof user.sec_uid !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(user.sec_uid)) {
    throw new AppError('AUTH_REQUIRED', '尚未登录抖音账号，请打开登录窗口完成扫码。', 'payload.identity')
  }
  return {
    secUid: user.sec_uid,
    nickname: asText(user.nickname).slice(0, 120) || '抖音用户',
    avatarUrl: firstUrl(asObj(user.avatar_thumb).url_list),
    followerCount: optionalNonNegInt(user.follower_count ?? user.mplatform_followers_count),
    followingCount: optionalNonNegInt(user.following_count),
    totalFavorited: optionalNonNegInt(user.total_favorited),
    awemeCount: optionalNonNegInt(user.aweme_count)
  }
}

function parseVideoTags(raw: unknown): { categoryL1: string; categoryL2: string } {
  if (!Array.isArray(raw)) return { categoryL1: '', categoryL2: '' }
  let categoryL1 = ''
  let categoryL2 = ''
  let firstNonEmpty = ''
  for (const entry of raw) {
    const obj = asObj(entry)
    const name = asText(obj.tag_name).trim().slice(0, 64)
    if (!name) continue
    const level = Number(obj.level)
    if (!firstNonEmpty && level !== 0) firstNonEmpty = name
    if (level === 1 && !categoryL1) categoryL1 = name
    else if (level === 2 && !categoryL2) categoryL2 = name
  }
  return {
    categoryL1: categoryL1 || firstNonEmpty,
    categoryL2
  }
}

function parseHashtags(data: Obj, title: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const extras = Array.isArray(data.text_extra) ? data.text_extra : []
  for (const item of extras) {
    const tag = asText(asObj(item).hashtag_name).trim().slice(0, 48)
    if (tag && !seen.has(tag)) {
      seen.add(tag)
      out.push(tag)
      if (out.length >= 20) return out
    }
  }
  for (const tag of extractHashtagsFromText(title)) {
    if (!seen.has(tag)) {
      seen.add(tag)
      out.push(tag)
      if (out.length >= 20) break
    }
  }
  return out
}

export function parseWork(value: unknown): Omit<WorkRecord, 'localCoverPath' | 'status'> {
  const data = asObj(value)
  const video = asObj(data.video)
  const author = asObj(data.author)
  const images = Array.isArray(data.images) ? data.images : []
  const rawCreateTime =
    typeof data.create_time === 'number'
      ? data.create_time
      : typeof data.create_time === 'string' && /^\d+$/.test(data.create_time)
        ? Number(data.create_time)
        : 0
  const rawDuration =
    typeof data.duration === 'number'
      ? data.duration
      : typeof video.duration === 'number'
        ? video.duration
        : 0

  const title = asText(data.desc).slice(0, 20_000)
  const { categoryL1, categoryL2 } = parseVideoTags(data.video_tag)
  const hashtags = parseHashtags(data, title)
  const authorSecUid =
    typeof author.sec_uid === 'string' && author.sec_uid.length <= 200 ? author.sec_uid : null

  const statistics = asObj(data.statistics)
  const hasStats = Object.keys(statistics).length > 0
  const statusObj = asObj(data.status)

  return {
    awemeId: numericId(data.aweme_id),
    title,
    authorName: asText(author.nickname).slice(0, 500),
    authorSecUid,
    authorAvatarUrl:
      firstUrl(asObj(author.avatar_thumb).url_list) ??
      firstUrl(asObj(author.avatar_medium).url_list),
    publishedAt: Number.isSafeInteger(rawCreateTime) && rawCreateTime > 0 ? rawCreateTime : 0,
    durationMs: Number.isSafeInteger(rawDuration) && rawDuration > 0 ? rawDuration : 0,
    mediaType: images.length > 0 ? 'gallery' : 'video',
    isLive: images.some((img: unknown) => !!(asObj(img).video || asObj(img).live_image)),
    coverUrl:
      firstUrl(asObj(video.cover).url_list) ??
      firstUrl(asObj(video.origin_cover).url_list) ??
      firstUrl(asObj(images[0]).url_list),
    categoryL1,
    categoryL2,
    hashtags,
    ...(hasStats
      ? {
          metrics: {
            diggCount: nonNegInt(statistics.digg_count),
            commentCount: nonNegInt(statistics.comment_count),
            collectCount: nonNegInt(statistics.collect_count),
            shareCount: nonNegInt(statistics.share_count),
            playCount: nonNegInt(statistics.play_count),
            downloadCount: nonNegInt(statistics.download_count)
          }
        }
      : {}),
    isTop: data.is_top === 1 || data.is_top === true,
    privateStatus: nonNegInt(statusObj.private_status)
  }
}

export function parseLikedPage(
  data: Obj,
  options: { allowEmpty?: boolean } = {}
): { items: Array<Omit<WorkRecord, 'localCoverPath' | 'status'>>; cursor: string; hasMore: boolean } {
  assertBusinessResponse(data, { operation: 'likes' })
  if (!Array.isArray(data.aweme_list)) {
    throw new AppError('INVALID_RESPONSE', '喜欢列表缺少 aweme_list 字段，断点未推进。')
  }
  if (![0, 1, false, true, '0', '1'].includes(data.has_more)) {
    throw new AppError('INVALID_RESPONSE', '接口缺少有效的 has_more 标记，断点未推进。')
  }
  const hasMore = data.has_more === 1 || data.has_more === true || data.has_more === '1'

  if (data.aweme_list.length === 0 && hasMore) {
    if (!options.allowEmpty) {
      throw new AppError('EMPTY_PAGE', '平台返回空页但仍标记有更多内容，已保留断点。')
    }
    if (data.max_cursor == null || /^0+$/.test(String(data.max_cursor))) {
      throw new AppError('EMPTY_PAGE', '空页缺少有效的下一页游标。')
    }
  }

  const cursor = pageCursor(data.max_cursor, hasMore)
  const items: Array<Omit<WorkRecord, 'localCoverPath' | 'status'>> = []
  for (const row of data.aweme_list) {
    try {
      items.push(parseWork(row))
    } catch {
      // Skip malformed single item without breaking the whole page
    }
  }
  return { items, cursor, hasMore }
}

function parseCursorWorkListPage(
  data: Obj,
  operation: 'collections' | 'collectFolderVideos' | 'posts',
  label: string,
  options: { allowEmpty?: boolean; preferMaxCursor?: boolean } = {}
): { items: Array<Omit<WorkRecord, 'localCoverPath' | 'status'>>; cursor: string; hasMore: boolean } {
  assertBusinessResponse(data, { operation })
  const rawHasMore = data.has_more
  if (rawHasMore !== undefined && ![0, 1, false, true, '0', '1'].includes(rawHasMore)) {
    throw new AppError('INVALID_RESPONSE', `${label}接口缺少有效的 has_more 标记，断点未推进。`)
  }
  const hasMore = rawHasMore === 1 || rawHasMore === true || rawHasMore === '1'

  const rawList = data.aweme_list
  if (rawList !== null && rawList !== undefined && !Array.isArray(rawList)) {
    throw new AppError('INVALID_RESPONSE', `${label} aweme_list 格式异常，断点未推进。`)
  }
  const list = Array.isArray(rawList) ? rawList : []
  const rawCursor = options.preferMaxCursor
    ? (data.max_cursor ?? data.cursor)
    : (data.cursor ?? data.max_cursor)

  if (list.length === 0 && hasMore) {
    if (!options.allowEmpty) {
      throw new AppError('EMPTY_PAGE', `${label}返回空页但仍标记有更多内容，已保留断点。`)
    }
    if (rawCursor == null || /^0+$/.test(String(rawCursor))) {
      throw new AppError('EMPTY_PAGE', `${label}空页缺少有效的下一页游标。`)
    }
  }

  const cursor = pageCursor(rawCursor, hasMore)
  const items: Array<Omit<WorkRecord, 'localCoverPath' | 'status'>> = []
  for (const row of list) {
    try {
      items.push(parseWork(row))
    } catch {
      // Skip malformed single item without breaking the whole page
    }
  }
  return { items, cursor, hasMore }
}

export function parseCollectionPage(
  data: Obj,
  options: { allowEmpty?: boolean; operation?: 'collections' | 'collectFolderVideos' } = {}
): { items: Array<Omit<WorkRecord, 'localCoverPath' | 'status'>>; cursor: string; hasMore: boolean } {
  return parseCursorWorkListPage(data, options.operation ?? 'collections', '收藏列表', {
    allowEmpty: options.allowEmpty,
    preferMaxCursor: false
  })
}

export function parsePostsPage(
  data: Obj,
  options: { allowEmpty?: boolean } = {}
): { items: Array<Omit<WorkRecord, 'localCoverPath' | 'status'>>; cursor: string; hasMore: boolean } {
  return parseCursorWorkListPage(data, 'posts', '发布作品列表', {
    allowEmpty: options.allowEmpty,
    preferMaxCursor: true
  })
}

export function parseCollectFoldersPage(data: Obj): {
  folders: ParsedCollectionFolder[]
  cursor: string
  hasMore: boolean
} {
  assertBusinessResponse(data, { operation: 'collectFolders' })
  const rawHasMore = data.has_more
  const hasMore = rawHasMore === 1 || rawHasMore === true || rawHasMore === '1'
  const rawList = data.collects_list
  if (rawList !== null && rawList !== undefined && !Array.isArray(rawList)) {
    throw new AppError('INVALID_RESPONSE', '收藏夹列表 collects_list 格式异常。')
  }
  const list = Array.isArray(rawList) ? rawList : []
  const folders: ParsedCollectionFolder[] = []
  for (const entry of list) {
    const obj = asObj(entry)
    try {
      const folderId = numericId(obj.collects_id_str ?? obj.collects_id)
      const name = asText(obj.collects_name).trim().slice(0, 120) || '未命名收藏夹'
      const rawCount = Number(obj.total_number ?? obj.media_count ?? obj.item_count ?? 0)
      folders.push({
        folderId,
        name,
        coverUrl:
          firstUrl(asObj(obj.cover).url_list) ??
          firstUrl(asObj(obj.app_cover).url_list),
        remoteCount: Number.isFinite(rawCount) && rawCount >= 0 ? Math.floor(rawCount) : 0
      })
    } catch {
      // Skip malformed folder entry
    }
  }
  const cursor = pageCursor(data.cursor, hasMore)
  return { folders, cursor, hasMore }
}

export function parseActionResponse(data: Obj, operation: 'unlike' | 'uncollect'): { ok: true } {
  assertBusinessResponse(data, { operation })
  return { ok: true }
}

export function parseMediaDetail(data: Obj, workId: string): MediaDetail {
  assertDetailResponse(data, workId)
  const detail = asObj(data.aweme_detail)
  const work = parseWork(detail)
  const video = asObj(detail.video)
  const music = asObj(detail.music)

  const bitRates = Array.isArray(video.bit_rate) ? video.bit_rate : []
  const h264BitRateUrls = bitRates
    .filter((rate: Obj) => !/bytevc1|h265|hevc/i.test(asText(rate.gear_name)))
    .flatMap((rate: Obj) => urls(asObj(rate.play_addr).url_list))

  const videos = [
    ...new Set([
      ...urls(asObj(video.play_addr_h264).url_list),
      ...h264BitRateUrls,
      ...urls(asObj(video.play_addr).url_list)
    ])
  ].slice(0, 12)

  const rawImages = Array.isArray(detail.images) ? detail.images : []
  const images: MediaImage[] = []
  for (const rawImg of rawImages) {
    const img = asObj(rawImg)
    const url = firstUrl(img.url_list)
    if (!url) continue
    images.push({
      url,
      liveUrl:
        firstUrl(asObj(img.video).play_addr?.url_list) ??
        firstUrl(asObj(img.live_image).url_list) ??
        firstUrl(asObj(img.video).url_list)
    })
  }

  return {
    awemeId: work.awemeId,
    title: work.title,
    authorName: work.authorName,
    publishedAt: work.publishedAt,
    mediaType: work.mediaType,
    isLive: work.isLive,
    videos,
    images,
    musicUrl:
      firstUrl(asObj(music.play_url).url_list) ??
      firstUrl(music.url_list) ??
      firstUrl(asObj(asObj(music.matched_pgc_sound).play_url).url_list),
    coverUrl: work.coverUrl
  }
}
