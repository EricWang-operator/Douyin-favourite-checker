import { parentPort, workerData } from 'node:worker_threads'
import { Store } from './database'
import type { WorkerRequest, WorkerResponse } from './protocol'

if (!parentPort) {
  throw new Error('database worker must run inside worker_threads')
}

const { dbPath } = workerData as { dbPath: string }
const store = new Store(dbPath)

parentPort.on('message', (req: WorkerRequest) => {
  const reply = (res: WorkerResponse) => parentPort!.postMessage(res)
  if (req.method === 'shutdown') {
    try {
      store.close()
      reply({ id: req.id, ok: true, result: true })
    } catch (error) {
      reply({ id: req.id, ok: false, error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  try {
    const fn = store[req.method] as (...args: unknown[]) => unknown
    if (typeof fn !== 'function') {
      reply({ id: req.id, ok: false, error: `Unknown storage method: ${String(req.method)}` })
      return
    }
    const result = fn.apply(store, req.args)
    reply({ id: req.id, ok: true, result })
  } catch (error) {
    reply({ id: req.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
})
