export type Operation =
  | 'self'
  | 'likes'
  | 'posts'
  | 'detail'
  | 'collections'
  | 'collectFolders'
  | 'collectFolderVideos'
  | 'unlike'
  | 'uncollect'

export interface PageRequest {
  id: string
  operation: Operation
  parameters: Record<string, string>
  body?: Record<string, string>
  method?: 'GET' | 'POST'
  csrf?: boolean
  timeout: number
}

// Executed inside the MAIN world of the Douyin page so cookies and page SDK tokens apply naturally.
async function requestInPage(request: PageRequest) {
  const paths: Record<Operation, string> = {
    self: '/aweme/v1/web/user/profile/self/',
    likes: '/aweme/v1/web/aweme/favorite/',
    posts: '/aweme/v1/web/aweme/post/',
    detail: '/aweme/v1/web/aweme/detail/',
    collections: '/aweme/v1/web/aweme/listcollection/',
    collectFolders: '/aweme/v1/web/collects/list/',
    collectFolderVideos: '/aweme/v1/web/collects/video/list/',
    unlike: '/aweme/v1/web/commit/item/digg/',
    uncollect: '/aweme/v1/web/aweme/collect/'
  }
  const defaultPostOps = new Set<Operation>(['collections', 'unlike', 'uncollect'])
  const method = request.method ?? (defaultPostOps.has(request.operation) ? 'POST' : 'GET')

  const scope = globalThis as typeof globalThis & {
    __dfcRequests?: Map<string, AbortController>
    __dfcCsrf?: { token: string; fetchedAt: number } | null
  }
  const controllers = (scope.__dfcRequests ??= new Map())
  const controller = new AbortController()
  controllers.set(request.id, controller)
  const timer = setTimeout(() => controller.abort(), request.timeout)

  const params = new URLSearchParams({
    device_platform: 'webapp',
    aid: '6383',
    channel: 'channel_pc_web',
    version_code: '290100',
    version_name: '29.1.0',
    update_version_code: '170400',
    cookie_enabled: 'true',
    platform: 'PC',
    ...request.parameters
  })

  try {
    if (request.operation !== 'self') {
      try {
        const token = document.cookie.match(/(?:^|;\s*)msToken=([^;]+)/)?.[1]
        if (token) {
          try {
            params.set('msToken', decodeURIComponent(token))
          } catch {
            params.set('msToken', token)
          }
        }
      } catch {
        // Ignore cookie read issues
      }
    }

    const headers: Record<string, string> = {
      accept: 'application/json, text/plain, */*'
    }

    if (request.csrf) {
      let csrfToken =
        scope.__dfcCsrf && Date.now() - scope.__dfcCsrf.fetchedAt < 20 * 60 * 1000
          ? scope.__dfcCsrf.token
          : ''
      if (!csrfToken) {
        try {
          const headRes = await fetch('https://www.douyin.com' + paths[request.operation], {
            method: 'HEAD',
            credentials: 'include',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
              'x-secsdk-csrf-request': '1',
              'x-secsdk-csrf-version': '1.2.22'
            }
          })
          const wareHeader = headRes.headers.get('x-ware-csrf-token') ?? ''
          const parsed = wareHeader.split(',')[1]?.trim() ?? ''
          if (parsed) {
            csrfToken = parsed
            scope.__dfcCsrf = { token: parsed, fetchedAt: Date.now() }
          }
        } catch {
          // Proceed even if HEAD preflight fails; page SecSDK may inject CSRF automatically
        }
      }
      if (csrfToken) {
        headers['x-secsdk-csrf-token'] = csrfToken
      }
    }

    let bodyText: string | undefined
    if (method === 'POST' && request.body && Object.keys(request.body).length > 0) {
      headers['content-type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
      bodyText = new URLSearchParams(request.body).toString()
    }

    const response = await fetch('https://www.douyin.com' + paths[request.operation] + '?' + params, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
      method,
      headers,
      ...(bodyText !== undefined ? { body: bodyText } : {})
    })

    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > 16 * 1024 * 1024) {
      return { id: request.id, error: 'TOO_LARGE' }
    }
    const text = await response.text()
    if (
      request.csrf &&
      (response.status === 403 || /"status_code"\s*:\s*10000\b/.test(text.slice(0, 300)))
    ) {
      scope.__dfcCsrf = null
    }
    return {
      id: request.id,
      status: response.status,
      body: text
    }
  } catch {
    return {
      id: request.id,
      error: controller.signal.aborted ? 'TIMEOUT' : 'NETWORK_ERROR'
    }
  } finally {
    clearTimeout(timer)
    controllers.delete(request.id)
  }
}

export function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export function buildPageScript(request: PageRequest): string {
  return `(${requestInPage.toString()})(${serializeForScript(request)})`
}
