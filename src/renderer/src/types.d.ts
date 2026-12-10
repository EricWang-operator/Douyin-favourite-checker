import type { DfcApi } from '../../preload/index'

declare global {
  interface Window {
    dfc: DfcApi
  }
}

export {}
