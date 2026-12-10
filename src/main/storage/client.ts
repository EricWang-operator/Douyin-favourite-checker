import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { AppError } from '../../shared/errors'
import type { StorageMethodName, StorageMethods, WorkerRequest, WorkerResponse } from './protocol'

export class StorageClient {
  private readonly worker: Worker
  private readonly pending = new Map<
    string,
    { resolve: (value: unknown) => void; reject: (reason?: unknown) => void }
  >()
  private closed = false

  constructor(dbPath: string, workerPath = join(__dirname, 'database-worker.cjs')) {
    this.worker = new Worker(workerPath, {
      workerData: { dbPath }
    })

    this.worker.on('message', (msg: WorkerResponse) => {
      const entry = this.pending.get(msg.id)
      if (!entry) return
      this.pending.delete(msg.id)
      if (msg.ok) {
        entry.resolve(msg.result)
      } else {
        entry.reject(new AppError('STORAGE_ERROR', msg.error ?? '本地数据库操作失败'))
      }
    })

    this.worker.on('error', (error: unknown) => {
      const msg = error instanceof Error ? error.message : String(error)
      for (const entry of this.pending.values()) {
        entry.reject(new AppError('STORAGE_ERROR', msg || '数据库工作线程异常'))
      }
      this.pending.clear()
    })

    this.worker.on('exit', (code) => {
      if (code !== 0 && this.pending.size > 0) {
        for (const entry of this.pending.values()) {
          entry.reject(new AppError('STORAGE_ERROR', `数据库工作线程意外退出 (code=${code})`))
        }
        this.pending.clear()
      }
    })
  }

  call<M extends StorageMethodName>(
    method: M,
    ...args: Parameters<StorageMethods[M]>
  ): Promise<ReturnType<StorageMethods[M]>> {
    if (this.closed) {
      return Promise.reject(new AppError('STORAGE_ERROR', '数据库已关闭'))
    }
    const id = randomUUID()
    const request: WorkerRequest = { id, method, args }
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject
      })
      this.worker.postMessage(request)
    })
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    const id = randomUUID()
    try {
      await Promise.race([
        new Promise<void>((resolve, reject) => {
          this.pending.set(id, { resolve: () => resolve(), reject })
          this.worker.postMessage({ id, method: 'shutdown', args: [] } satisfies WorkerRequest)
        }),
        new Promise<void>((resolve) => setTimeout(resolve, 2000))
      ])
    } catch {
      // Ignore shutdown error
    } finally {
      this.pending.clear()
      await this.worker.terminate()
    }
  }
}
