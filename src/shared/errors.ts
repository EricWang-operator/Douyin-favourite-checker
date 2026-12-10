export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'VERIFICATION_REQUIRED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_RISK_CONTROL'
  | 'EMPTY_RESPONSE'
  | 'EMPTY_PAGE'
  | 'CONTENT_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'BROWSER_NOT_READY'
  | 'BROWSER_CRASHED'
  | 'PAGE_CHANGED'
  | 'INVALID_RESPONSE'
  | 'UPSTREAM_CHANGED'
  | 'BUSY'
  | 'CANCELLED'
  | 'STORAGE_ERROR'
  | 'INTERNAL_ERROR'

export interface SerializedError {
  name: string
  code: ErrorCode
  message: string
  rule?: string
  retryAt?: number
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly rule?: string
  readonly retryAt?: number

  constructor(code: ErrorCode, message: string, rule?: string, retryAt?: number) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.rule = rule
    this.retryAt = retryAt
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  if (error instanceof Error) {
    return new AppError('INTERNAL_ERROR', error.message || '未知内部错误')
  }
  return new AppError('INTERNAL_ERROR', typeof error === 'string' ? error : '未知内部错误')
}

export function serializeError(error: unknown): SerializedError {
  const appErr = toAppError(error)
  return {
    name: appErr.name,
    code: appErr.code,
    message: appErr.message,
    ...(appErr.rule ? { rule: appErr.rule } : {}),
    ...(appErr.retryAt ? { retryAt: appErr.retryAt } : {})
  }
}
