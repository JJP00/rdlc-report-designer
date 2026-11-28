import type { ScopeRef } from '@rdlc-designer/contracts';
import type { RdlcNode } from '../tree/RdlcNode.js';

/**
 * Comandos internos (no viajan por IPC: el front usa el catálogo público). Son
 * los pegados, que necesitan los subárboles del portapapeles de la sesión.
 */

/**
 * Pega un clon del portapapeles: el nodo origen vive **desprendido** del
 * documento (lo guardó `copy`/`cut`), así que cada pegado clona y renombra.
 */
export interface InsertCloneCommand {
  readonly cmd: 'insertClone';
  readonly scope: ScopeRef;
  readonly index: number;
  readonly source: RdlcNode;
}

/**
 * Pega **varios** clones consecutivos del portapapeles (multiselección): cada
 * origen se clona y renombra; todo es **un solo paso de undo**.
 */
export interface InsertClonesCommand {
  readonly cmd: 'insertClones';
  readonly scope: ScopeRef;
  readonly index: number;
  readonly sources: RdlcNode[];
}

/**
 * Pega un bloque de **celdas** del portapapeles en un Tablix: `(row, col)` es la
 * celda ancla y cada entrada cae en `(row + dRow, col + dCol)`. Un solo paso de
 * undo; lo que no cabe en la tabla se descarta (nunca la hace crecer).
 */
export interface InsertCellClonesCommand {
  readonly cmd: 'insertCellClones';
  /** Nombre del Tablix. */
  readonly id: string;
  readonly row: number;
  readonly col: number;
  readonly entries: { dRow: number; dCol: number; source: RdlcNode }[];
}

export type InternalCommand = InsertCloneCommand | InsertClonesCommand | InsertCellClonesCommand;

/** Referencia de scope usada por los tests/diagnóstico. */
export type { ScopeRef };
