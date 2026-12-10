import type { ReportMetaDto } from '@rdlc-designer/contracts';

let currentMeta: ReportMetaDto | null = null;

export function setCompletionMeta(meta: ReportMetaDto | null): void {
  currentMeta = meta;
}

export function getCompletionMeta(): ReportMetaDto | null {
  return currentMeta;
}
