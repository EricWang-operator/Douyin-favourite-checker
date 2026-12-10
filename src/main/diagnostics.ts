import type { BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import os from 'node:os'
import type { StorageStats } from './storage/database'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface LogEntry {
  ts: string
  level: LogLevel
  scope: string
  message: string
}

const MAX_LOG_ENTRIES = 500
const ringBuffer: LogEntry[] = []

export function redactText(input: string): string {
  return input
    .replace(/(sessionid(?:_ss)?|sid_guard|msToken|ttwid|passport_csrf_token|uid_tt(?:_ss)?)=([^;\s&]+)/gi, '$1=[REDACTED]')
    .replace(/((?:cookie|authorization|x-secsdk-csrf-token)\s*[:=]\s*)([^\r\n]+)/gi, '$1[REDACTED]')
    .replace(/sec_u(?:id|ser_id)=([A-Za-z0-9_-]{6,})/gi, 'sec_uid=[REDACTED]')
    .replace(/\bMS4wLjABAAAA[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_SEC_UID]')
    .replace(/\/Users\/[^/\s]+/g, '/Users/[USER]')
}

export function logEvent(level: LogLevel, scope: string, message: string): void {
  const entry: LogEntry = {
    ts: new Date().toISOString(),
    level,
    scope,
    message: redactText(message)
  }
  ringBuffer.push(entry)
  if (ringBuffer.length > MAX_LOG_ENTRIES) {
    ringBuffer.shift()
  }
}

export function getRedactedLogs(): LogEntry[] {
  return [...ringBuffer]
}

export async function exportDiagnosticsFile(
  parentWindow: BrowserWindow | null,
  stats: StorageStats
): Promise<{ canceled: boolean; filePath?: string }> {
  const { app, dialog } = await import('electron')
  const dateStamp = new Date().toISOString().slice(0, 10)
  const options: Electron.SaveDialogOptions = {
    title: '导出脱敏诊断日志',
    defaultPath: `dfc-diagnostics-${dateStamp}.json`,
    filters: [{ name: 'JSON 文件', extensions: ['json'] }]
  }
  const result = parentWindow
    ? await dialog.showSaveDialog(parentWindow, options)
    : await dialog.showSaveDialog(options)

  if (result.canceled || !result.filePath) {
    return { canceled: true }
  }

  const report = {
    exportedAt: new Date().toISOString(),
    app: {
      name: app.getName(),
      version: app.getVersion(),
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome
    },
    system: {
      platform: process.platform,
      arch: process.arch,
      release: os.release()
    },
    storageStats: stats,
    logs: getRedactedLogs()
  }

  writeFileSync(result.filePath, redactText(JSON.stringify(report, null, 2)), 'utf8')
  return { canceled: false, filePath: result.filePath }
}
