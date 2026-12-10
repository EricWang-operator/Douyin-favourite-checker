import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export interface AppPaths {
  dataRoot: string
  dbPath: string
  coversDir: string
  backupsDir: string
}

export function resolveAppPaths(): AppPaths {
  const dataRoot = process.env.DFC_DATA_DIR?.trim() || app.getPath('userData')
  const coversDir = join(dataRoot, 'covers')
  const backupsDir = join(dataRoot, 'backups')
  mkdirSync(dataRoot, { recursive: true })
  mkdirSync(coversDir, { recursive: true })
  mkdirSync(backupsDir, { recursive: true })
  return {
    dataRoot,
    dbPath: join(dataRoot, 'library.sqlite'),
    coversDir,
    backupsDir
  }
}
