import { net, protocol, session } from 'electron'
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { MediaDetail } from '../../shared/contracts'
import { AppError } from '../../shared/errors'
import type { DouyinEngine } from '../douyin/engine'
import { MEDIA_CDN_HOSTS, parseMediaDetail, safeMediaUrl } from '../douyin/parse'
import type { StorageClient } from '../storage/client'
import { logEvent } from '../diagnostics'

const MAX_COVER_BYTES = 5 * 1024 * 1024

export class MediaService {
  private readonly coversDir: string
  private draining = false
  private stopped = false
  private paused = false

  constructor(
    dataRoot: string,
    private readonly db: Pick<StorageClient, 'call'>,
    private readonly engine: Pick<DouyinEngine, 'request'>
  ) {
    this.coversDir = join(dataRoot, 'covers')
    mkdirSync(this.coversDir, { recursive: true })
  }

  registerProtocolsAndHeaders(): void {
    protocol.handle('dfc-media', async (request) => {
      try {
        const url = new URL(request.url)
        if (url.hostname !== 'cover') {
          return new Response('Not Found', { status: 404 })
        }
        const awemeId = url.pathname.replace(/^\/+/, '')
        if (!/^\d{1,30}$/.test(awemeId)) {
          return new Response('Bad Request', { status: 400 })
        }
        const filename = await this.db.call('getLocalCover', awemeId)
        if (!filename || !/^[0-9a-zA-Z._-]+$/.test(filename)) {
          return new Response('Not Found', { status: 404 })
        }
        const fullPath = join(this.coversDir, filename)
        if (!existsSync(fullPath)) {
          return new Response('Not Found', { status: 404 })
        }
        return net.fetch(pathToFileURL(fullPath).href)
      } catch {
        return new Response('Not Found', { status: 404 })
      }
    })

    // Ensure Electron renderer media elements (<video>, <img>) send Douyin Referer to CDN hosts
    session.defaultSession.webRequest.onBeforeSendHeaders(
      {
        urls: ['https://*/*']
      },
      (details, callback) => {
        try {
          const url = new URL(details.url)
          const isDouyinMedia = MEDIA_CDN_HOSTS.some(
            (h) => url.hostname === h || url.hostname.endsWith('.' + h)
          )
          if (isDouyinMedia) {
            details.requestHeaders['Referer'] = 'https://www.douyin.com/'
            delete details.requestHeaders['Origin']
          }
        } catch {
          // Ignore malformed URL
        }
        callback({ requestHeaders: details.requestHeaders })
      }
    )
  }

  removeCoverFiles(filenames: string[]): void {
    for (const name of filenames) {
      if (!/^[0-9a-zA-Z._-]+$/.test(name)) continue
      try {
        unlinkSync(join(this.coversDir, name))
      } catch {
        // Ignore missing file
      }
    }
  }

  enqueueCoverDownloads(): void {
    if (this.draining || this.stopped || this.paused) return
    void this.drainCoverQueue()
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    if (!paused) {
      this.enqueueCoverDownloads()
    }
  }

  stop(): void {
    this.stopped = true
  }

  private async drainCoverQueue(): Promise<void> {
    this.draining = true
    try {
      while (!this.stopped && !this.paused) {
        const pending = await this.db.call('listPendingCoverDownloads', 60)
        if (pending.length === 0) break

        // Concurrency = 6
        for (let i = 0; i < pending.length; i += 6) {
          if (this.stopped || this.paused) break
          const batch = pending.slice(i, i + 6)
          await Promise.all(batch.map((item) => this.downloadCover(item.awemeId, item.coverUrl)))
        }
      }
    } catch (error) {
      logEvent('debug', 'media', `Cover queue error: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.draining = false
    }
  }

  private async downloadCover(awemeId: string, rawUrl: string): Promise<void> {
    const url = safeMediaUrl(rawUrl)
    if (!url || !/^\d{1,30}$/.test(awemeId)) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Referer: 'https://www.douyin.com/',
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        }
      })
      if (!res.ok) return
      const contentType = res.headers.get('content-type') ?? ''
      const ext = contentType.includes('webp')
        ? 'webp'
        : contentType.includes('png')
          ? 'png'
          : 'jpg'
      const arrBuf = await res.arrayBuffer()
      if (arrBuf.byteLength === 0 || arrBuf.byteLength > MAX_COVER_BYTES) return

      const filename = `${awemeId}.${ext}`
      const tmpPath = join(this.coversDir, `${filename}.tmp`)
      const targetPath = join(this.coversDir, filename)
      writeFileSync(tmpPath, Buffer.from(arrBuf))
      renameSync(tmpPath, targetPath)
      await this.db.call('setLocalCover', awemeId, filename)
    } catch {
      // Ignore individual cover download failures; remote fallback remains available
    } finally {
      clearTimeout(timer)
    }
  }

  async resolvePlaybackMedia(accountId: string, awemeId: string): Promise<MediaDetail> {
    if (!/^\d{1,30}$/.test(awemeId)) {
      throw new AppError('INVALID_RESPONSE', '无效的作品 ID')
    }
    try {
      const raw = await this.engine.request(accountId, 'detail', { aweme_id: awemeId })
      const detail = parseMediaDetail(raw, awemeId)
      if (detail.coverUrl) {
        await this.db.call('updateWorkCover', awemeId, detail.coverUrl)
        void this.downloadCover(awemeId, detail.coverUrl)
      }
      return detail
    } catch (error) {
      if (error instanceof AppError && error.code === 'CONTENT_UNAVAILABLE') {
        await this.db.call('markWorkUnavailable', awemeId)
        return {
          awemeId,
          title: '',
          authorName: '',
          publishedAt: 0,
          mediaType: 'video',
          isLive: false,
          videos: [],
          images: [],
          musicUrl: null,
          coverUrl: null,
          unavailableReason: error.message
        }
      }
      throw error
    }
  }
}
