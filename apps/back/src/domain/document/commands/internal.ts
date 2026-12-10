import type { ScopeRef } from '@rdlc-designer/contracts';
import type { RdlcNode } from '../tree/RdlcNode.js';

export interface InsertCloneCommand {
  readonly cmd: 'insertClone';
  readonly scope: ScopeRef;
  readonly index: number;
  readonly source: RdlcNode;
}

export interface InsertClonesCommand {
  readonly cmd: 'insertClones';
  readonly scope: ScopeRef;
  readonly index: number;
  readonly sources: RdlcNode[];
}

export interface InsertCellClonesCommand {
  readonly cmd: 'insertCellClones';
  readonly id: string;
  readonly row: number;
  readonly col: number;
  readonly entries: { dRow: number; dCol: number; source: RdlcNode }[];
}

export type InternalCommand = InsertCloneCommand | InsertClonesCommand | InsertCellClonesCommand;

export type { ScopeRef };
