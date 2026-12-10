import type { LikedAtSource } from '../../shared/contracts'

const MIN_DOUYIN_EPOCH_MS = Date.UTC(2016, 8, 1) // 2016-09-01

export interface EstimatedLikedTime {
  approxLikedAt: number
  likedAtSource: LikedAtSource
}

export function parseValidCursorMs(cursor: string | number | null | undefined, nowMs = Date.now()): number | null {
  const str = typeof cursor === 'number' ? String(cursor) : typeof cursor === 'string' ? cursor.trim() : ''
  if (!/^\d{13}$/.test(str)) return null
  const ms = Number(str)
  if (!Number.isSafeInteger(ms)) return null
  if (ms < MIN_DOUYIN_EPOCH_MS || ms > nowMs + 86_400_000) return null
  return ms
}

export function estimatePageLikedTimestamps(params: {
  requestCursor: string
  nextCursor: string
  hasMore: boolean
  items: Array<{ publishedAt: number }>
  nowMs?: number
}): EstimatedLikedTime[] {
  const nowMs = params.nowMs ?? Date.now()
  const maxSec = Math.floor(nowMs / 1000)
  const count = params.items.length
  if (count === 0) return []

  const reqMs = parseValidCursorMs(params.requestCursor, nowMs)
  const nextMs = parseValidCursorMs(params.nextCursor, nowMs)

  return params.items.map((item, idx) => {
    let approxSec = 0
    let source: LikedAtSource = 'published_fallback'

    if (reqMs !== null && nextMs !== null && reqMs >= nextMs) {
      // Interpolate linearly across the page between requestCursor (newest in page) and nextCursor (oldest)
      const ratio = count <= 1 ? 0 : idx / (count - 1)
      approxSec = Math.round((reqMs - (reqMs - nextMs) * ratio) / 1000)
      source = 'cursor_ms'
    } else if (reqMs !== null) {
      approxSec = Math.round(reqMs / 1000)
      source = 'cursor_ms'
    } else if (nextMs !== null) {
      // Page 0 where requestCursor is '0': nextMs corresponds to the oldest item on page 0.
      // Estimate items between nowMs (or nextMs) and nextMs.
      approxSec = Math.round(nextMs / 1000)
      source = 'cursor_ms'
    } else if (item.publishedAt > 0) {
      approxSec = item.publishedAt
      source = 'published_fallback'
    }

    if (source === 'cursor_ms') {
      if (item.publishedAt > 0 && approxSec < item.publishedAt) {
        approxSec = item.publishedAt
      }
      if (approxSec > maxSec) {
        approxSec = maxSec
      }
    }

    return { approxLikedAt: approxSec, likedAtSource: source }
  })
}
