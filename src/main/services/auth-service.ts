import type { Account } from '../../shared/contracts'
import { AppError, toAppError } from '../../shared/errors'
import type { DouyinEngine } from '../douyin/engine'
import { parseIdentity } from '../douyin/parse'
import type { StorageClient } from '../storage/client'
import { logEvent } from '../diagnostics'

export interface AuthServiceCallbacks {
  onAccountMerged?: (fromAccountId: string, toAccountId: string) => void
  onAuthError?: (accountId: string, error: AppError) => void
}

export class AuthService {
  private verifyingLogin = false

  constructor(
    private readonly db: Pick<StorageClient, 'call'>,
    private readonly engine: Pick<DouyinEngine, 'request' | 'show' | 'hide' | 'logout' | 'purgeSession'>,
    private readonly onUpdated: () => void,
    private readonly callbacks?: AuthServiceCallbacks
  ) {}

  async verifyAccount(accountId: string): Promise<Account> {
    const raw = await this.engine.request(accountId, 'self')
    const identity = parseIdentity(raw)
    const current = await this.db.call('getAccount', accountId)

    if (
      current &&
      current.secUid &&
      current.secUid !== identity.secUid &&
      (current.likesCount > 0 || current.collectionsCount > 0 || current.postsCount > 0)
    ) {
      throw new AppError(
        'AUTH_REQUIRED',
        `当前扫码账号「${identity.nickname || '抖音用户'}」与本地账号「${current.nickname}」不一致。为避免数据混淆，请点击「切换账号 → 添加并登录新账号」登录其他抖音账号。`
      )
    }

    const { account, mergedFromAccountId } = await this.db.call(
      'bindAccountIdentity',
      accountId,
      identity
    )

    if (mergedFromAccountId) {
      try {
        await this.engine.purgeSession(mergedFromAccountId)
      } catch {
        // Best-effort cleanup of merged session partition
      }
      this.callbacks?.onAccountMerged?.(mergedFromAccountId, account.id)
      logEvent('info', 'auth', `Merged duplicate account ${mergedFromAccountId} into ${account.id}`)
    }

    logEvent('info', 'auth', `Verified account ${accountId}`)
    this.onUpdated()
    return account
  }

  async openLoginWindow(accountId: string): Promise<void> {
    await this.engine.show(accountId, 'login')
  }

  async handleAuthCookieChanged(accountId: string): Promise<void> {
    if (this.verifyingLogin) return
    this.verifyingLogin = true
    try {
      // Wait briefly for all session cookies to settle after QR login
      await new Promise((r) => setTimeout(r, 900))
      const acc = await this.db.call('getAccount', accountId)
      if (!acc) return
      await this.verifyAccount(accountId)
      this.engine.hide(accountId)
    } catch (error) {
      const appErr = toAppError(error)
      if (appErr.code === 'AUTH_REQUIRED' && appErr.message.includes('不一致')) {
        this.callbacks?.onAuthError?.(accountId, appErr)
      }
      logEvent('debug', 'auth', `Auto-verify after cookie change deferred: ${appErr.code}`)
    } finally {
      this.verifyingLogin = false
    }
  }

  async logoutAccount(accountId: string): Promise<void> {
    await this.engine.logout(accountId)
    await this.db.call('markAccountLoggedOut', accountId)
    logEvent('info', 'auth', `Logged out account ${accountId}`)
    this.onUpdated()
  }

  async deleteAccount(accountId: string): Promise<string[]> {
    await this.engine.purgeSession(accountId)
    const orphanedCovers = await this.db.call('deleteAccount', accountId)
    logEvent('info', 'auth', `Deleted account ${accountId}, orphanedCovers=${orphanedCovers.length}`)
    this.onUpdated()
    return orphanedCovers
  }
}
