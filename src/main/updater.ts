import type { UpdateInfo } from '../shared/contracts'

export const GITHUB_REPO = 'EricWang-operator/Douyin-favourite-checker'

export function parseSemver(version: string): [number, number, number] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest)
  const b = parseSemver(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true
    if (a[i] < b[i]) return false
  }
  return false
}

export async function checkForUpdates(
  currentVersion: string,
  repo = GITHUB_REPO
): Promise<UpdateInfo> {
  const checkedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)

  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `douyin-favourite-checker/${currentVersion}`
      }
    })

    if (res.status === 404) {
      return {
        currentVersion,
        latestVersion: null,
        hasUpdate: false,
        releaseUrl: `https://github.com/${repo}/releases`,
        publishedAt: null,
        checkedAt
      }
    }

    if (!res.ok) {
      return {
        currentVersion,
        latestVersion: null,
        hasUpdate: false,
        releaseUrl: null,
        publishedAt: null,
        checkedAt,
        error: `GitHub API 返回 HTTP ${res.status}`
      }
    }

    const data = (await res.json()) as {
      tag_name?: string
      html_url?: string
      published_at?: string
    }
    const latest = typeof data.tag_name === 'string' ? data.tag_name.replace(/^v/, '') : null
    const releaseUrl =
      typeof data.html_url === 'string' && data.html_url.startsWith('https://github.com/')
        ? data.html_url
        : `https://github.com/${repo}/releases`

    return {
      currentVersion,
      latestVersion: latest,
      hasUpdate: latest ? isNewerVersion(latest, currentVersion) : false,
      releaseUrl,
      publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
      checkedAt
    }
  } catch (error) {
    return {
      currentVersion,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: null,
      publishedAt: null,
      checkedAt,
      error: error instanceof Error ? error.message : '检查更新失败'
    }
  } finally {
    clearTimeout(timer)
  }
}
