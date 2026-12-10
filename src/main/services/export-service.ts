import type { BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import type { ExportFormat, ExportResult, LibraryScope, WorkListItem } from '../../shared/contracts'

function formatTimestampIso(ts: number): string {
  if (!ts || ts <= 0) return ''
  return new Date(ts * 1000).toISOString()
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value)
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function formatWorksAsJson(works: WorkListItem[]): string {
  const payload = works.map((item) => ({
    awemeId: item.awemeId,
    url: `https://www.douyin.com/video/${item.awemeId}`,
    title: item.title,
    authorName: item.authorName,
    category: item.category ?? '',
    mediaType: item.mediaType,
    isLive: item.isLive,
    status: item.status,
    publishedAt: formatTimestampIso(item.publishedAt),
    approxLikedAt: formatTimestampIso(item.approxLikedAt),
    likedAtSource: item.likedAtSource,
    diggCount: item.diggCount,
    commentCount: item.commentCount,
    collectCount: item.collectCount,
    shareCount: item.shareCount,
    playCount: item.playCount,
    downloadCount: item.downloadCount
  }))
  return JSON.stringify(payload, null, 2)
}

export function formatWorksAsCsv(works: WorkListItem[]): string {
  const headers = [
    'awemeId',
    'url',
    'title',
    'authorName',
    'category',
    'mediaType',
    'status',
    'publishedAt',
    'approxLikedAt',
    'likedAtSource',
    'diggCount',
    'commentCount',
    'collectCount',
    'shareCount',
    'playCount',
    'downloadCount'
  ]
  const lines = [headers.join(',')]
  for (const w of works) {
    lines.push(
      [
        escapeCsvCell(w.awemeId),
        escapeCsvCell(`https://www.douyin.com/video/${w.awemeId}`),
        escapeCsvCell(w.title),
        escapeCsvCell(w.authorName),
        escapeCsvCell(w.category ?? ''),
        escapeCsvCell(w.mediaType),
        escapeCsvCell(w.status),
        escapeCsvCell(formatTimestampIso(w.publishedAt)),
        escapeCsvCell(formatTimestampIso(w.approxLikedAt)),
        escapeCsvCell(w.likedAtSource),
        escapeCsvCell(w.diggCount),
        escapeCsvCell(w.commentCount),
        escapeCsvCell(w.collectCount),
        escapeCsvCell(w.shareCount),
        escapeCsvCell(w.playCount),
        escapeCsvCell(w.downloadCount)
      ].join(',')
    )
  }
  return '\uFEFF' + lines.join('\r\n')
}

export async function saveWorksExport(
  parentWindow: BrowserWindow | null,
  works: WorkListItem[],
  format: ExportFormat,
  scope: LibraryScope = 'likes'
): Promise<ExportResult> {
  const { dialog } = await import('electron')
  const ext = format === 'csv' ? 'csv' : 'json'
  const dateStamp = new Date().toISOString().slice(0, 10)
  const prefix =
    scope === 'collections'
      ? 'douyin-collections'
      : scope === 'posts'
        ? 'douyin-posts'
        : 'douyin-likes'
  const title =
    scope === 'collections'
      ? '导出抖音收藏列表'
      : scope === 'posts'
        ? '导出我发布的抖音作品'
        : '导出抖音点赞列表'
  const options: Electron.SaveDialogOptions = {
    title,
    defaultPath: `${prefix}-${dateStamp}.${ext}`,
    filters: [
      format === 'csv'
        ? { name: 'CSV 表格文件', extensions: ['csv'] }
        : { name: 'JSON 数据文件', extensions: ['json'] }
    ]
  }
  const result = parentWindow
    ? await dialog.showSaveDialog(parentWindow, options)
    : await dialog.showSaveDialog(options)

  if (result.canceled || !result.filePath) {
    return { canceled: true }
  }

  const content = format === 'csv' ? formatWorksAsCsv(works) : formatWorksAsJson(works)
  writeFileSync(result.filePath, content, 'utf8')
  return {
    canceled: false,
    filePath: result.filePath,
    count: works.length
  }
}
