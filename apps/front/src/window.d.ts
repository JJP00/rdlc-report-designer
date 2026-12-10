import type { RdlcApi } from '@rdlc-designer/contracts';
import type { BenchResult } from '@/lib/bench';

declare global {
  interface Window {
    api: RdlcApi;
    __benchResult?: BenchResult;
  }
}

export {};
