import type { Account } from '../../shared/contracts'
import { toAppError } from '../../shared/errors'
import type { DouyinEngine } from '../douyin/engine'
import { parseIdentity } from '../douyin/parse'
import type { StorageClient } from '../storage/client'
import { logEvent } from '../diagnostics'

export class AuthService {
  private verifyingLogin = false

  constructor(
    private readonly db: Pick<StorageClient, 'call'>,
    private readonly engine: Pick<DouyinEngine, 'request' | 'show' | 'hide' | 'logout' | 'purgeSession'>,
    private readonly onUpdated: () => void
  ) {}

  async verifyAccount(accountId: string): Promise<Account> {
    const raw = await this.engine.request(accountId, 'self')
    const identity = parseIdentity(raw)
    const updated = await this.db.call('updateAccountIdentity', accountId, identity)
    logEvent('info', 'auth', `Verified account ${accountId}`)
    this.onUpdated()
    return updated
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
      await this.verifyAccount(accountId)
      this.engine.hide(accountId)
    } catch (error) {
      const appErr = toAppError(error)
      logEvent('debug', 'auth', `Auto-verify after cookie change deferred: ${appErr.code}`)
    } finally {
      this.verifyingLogin = false
    }
  }

  async logoutAccount(accountId: string): Promise<void> {
    await this.engine.logout(accountId)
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
