import type { RdlcCommand } from '@rdlc-designer/contracts';
import type { DocumentIndex } from '../index/DocumentIndex.js';
import type { DocumentChange, RdlcNode } from '../tree/RdlcNode.js';
import type { InternalCommand } from './internal.js';

export interface CommandContext {
  readonly root: RdlcNode;
  readonly index: DocumentIndex;
}

export type DomainCommand = RdlcCommand | InternalCommand;

export interface AppliedEntry {
  id: string;
  values: Record<string, unknown>;
}

export interface CommandOutcome {
  readonly applied?: AppliedEntry[];
  readonly createdId?: string;
  readonly createdIds?: string[];
  readonly cells?: { done: number; total: number };
  readonly snapshotOut?: boolean;
}

export type AppliedCommand = CommandOutcome & { readonly change: DocumentChange };
