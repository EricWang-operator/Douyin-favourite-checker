import { describe, expect, it } from 'vitest'
import { estimatePageLikedTimestamps, parseValidCursorMs } from '../src/main/douyin/cursor-time'

describe('cursor-time estimator', () => {
  it('validates 13-digit Douyin millisecond cursors', () => {
    const now = Date.UTC(2026, 5, 1)
    expect(parseValidCursorMs('0', now)).toBeNull()
    expect(parseValidCursorMs('12345', now)).toBeNull()
    expect(parseValidCursorMs('1400000000000', now)).toBeNull() // Before 2016
    expect(parseValidCursorMs('1650000000000', now)).toBe(1650000000000)
  })

  it('interpolates timestamps across page between requestCursor and nextCursor', () => {
    const reqMs = Date.UTC(2023, 8, 10)
    const nextMs = Date.UTC(2023, 6, 10)
    const items = [
      { publishedAt: Math.floor(Date.UTC(2020, 1, 1) / 1000) },
      { publishedAt: Math.floor(Date.UTC(2021, 1, 1) / 1000) },
      { publishedAt: Math.floor(Date.UTC(2022, 1, 1) / 1000) }
    ]

    const result = estimatePageLikedTimestamps({
      requestCursor: String(reqMs),
      nextCursor: String(nextMs),
      hasMore: true,
      items,
      nowMs: Date.UTC(2026, 5, 1)
    })

    expect(result).toHaveLength(3)
    expect(result[0]).toEqual({
      approxLikedAt: Math.round(reqMs / 1000),
      likedAtSource: 'cursor_ms'
    })
    expect(result[2]).toEqual({
      approxLikedAt: Math.round(nextMs / 1000),
      likedAtSource: 'cursor_ms'
    })
    expect(result[1]!.approxLikedAt).toBeGreaterThan(result[2]!.approxLikedAt)
    expect(result[1]!.approxLikedAt).toBeLessThan(result[0]!.approxLikedAt)
  })

  it('clamps approxLikedAt to at least publishedAt and falls back when cursors are invalid', () => {
    const pub2024 = Math.floor(Date.UTC(2024, 2, 1) / 1000)
    const olderCursorMs = Date.UTC(2023, 0, 1)

    const clamped = estimatePageLikedTimestamps({
      requestCursor: String(olderCursorMs),
      nextCursor: '0',
      hasMore: false,
      items: [{ publishedAt: pub2024 }],
      nowMs: Date.UTC(2026, 5, 1)
    })
    expect(clamped[0]).toEqual({ approxLikedAt: pub2024, likedAtSource: 'cursor_ms' })

    const fallback = estimatePageLikedTimestamps({
      requestCursor: '0',
      nextCursor: '0',
      hasMore: false,
      items: [{ publishedAt: pub2024 }],
      nowMs: Date.UTC(2026, 5, 1)
    })
    expect(fallback[0]).toEqual({ approxLikedAt: pub2024, likedAtSource: 'published_fallback' })
  })
})
