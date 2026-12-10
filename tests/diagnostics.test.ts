import { describe, expect, it } from 'vitest'
import { redactText } from '../src/main/diagnostics'

describe('diagnostics redaction', () => {
  it('masks cookies, tokens, sec_uid, and macOS user home directory paths', () => {
    const raw = [
      'Cookie: sessionid=secret123; msToken=tok_abc',
      'dbPath=/Users/wxh/Library/Application Support/dfc/library.sqlite',
      'url=https://www.douyin.com/aweme/v1/web/aweme/favorite/?sec_user_id=MS4wLjABAAAA_SENSITIVE_UID_12345&msToken=xyz999'
    ].join('\n')
    const safe = redactText(raw)

    expect(safe).not.toContain('secret123')
    expect(safe).not.toContain('tok_abc')
    expect(safe).not.toContain('xyz999')
    expect(safe).not.toContain('/Users/wxh/')
    expect(safe).not.toContain('MS4wLjABAAAA_SENSITIVE_UID_12345')
    expect(safe).toContain('/Users/[USER]/Library/Application Support/dfc/library.sqlite')
  })
})
