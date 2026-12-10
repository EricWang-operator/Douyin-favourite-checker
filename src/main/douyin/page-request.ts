export type Operation = 'self' | 'likes' | 'detail'

export interface PageRequest {
  id: string
  operation: Operation
  parameters: Record<string, string>
  timeout: number
}

// Executed inside the MAIN world of the Douyin page so cookies and page SDK tokens apply naturally.
async function requestInPage(request: PageRequest) {
  const paths: Record<Operation, string> = {
    self: '/aweme/v1/web/user/profile/self/',
    likes: '/aweme/v1/web/aweme/favorite/',
    detail: '/aweme/v1/web/aweme/detail/'
  }
  const scope = globalThis as typeof globalThis & { __dfcRequests?: Map<string, AbortController> }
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
    if (request.operation === 'likes') {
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

    const response = await fetch('https://www.douyin.com' + paths[request.operation] + '?' + params, {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
      method: 'GET',
      headers: {
        accept: 'application/json, text/plain, */*'
      }
    })

    const length = Number(response.headers.get('content-length') ?? 0)
    if (length > 16 * 1024 * 1024) {
      return { id: request.id, error: 'TOO_LARGE' }
    }
    return {
      id: request.id,
      status: response.status,
      body: await response.text()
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
