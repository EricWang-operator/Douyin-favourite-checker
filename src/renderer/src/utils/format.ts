export function formatYearMonthDate(unixSeconds: number): string {
  if (!unixSeconds || unixSeconds <= 0) return '未知时间'
  const d = new Date(unixSeconds * 1000)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDuration(ms: number): string {
  if (!ms || ms <= 0) return ''
  const totalSec = Math.round(ms / 1000)
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  return `${min}:${String(sec).padStart(2, '0')}`
}

export function formatRelativeTime(unixSeconds: number | null): string {
  if (!unixSeconds) return '从未同步'
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds)
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`
  return formatYearMonthDate(unixSeconds)
}

export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 100_000_000) {
    const val = n / 100_000_000
    return `${val >= 10 ? Math.round(val) : val.toFixed(1)}亿`
  }
  if (n >= 10_000) {
    const val = n / 10_000
    return `${val >= 100 ? Math.round(val) : val.toFixed(1)}万`
  }
  return n.toLocaleString()
}

export function extractIpcErrorMessage(err: unknown, fallback = '操作失败'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  const cleaned = raw
    .replace(/^Error invoking remote method '[^']+':\s*(?:(?:App)?Error:\s*)?/i, '')
    .trim()
  return cleaned || fallback
}
