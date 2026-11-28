import type { RdlcCommand } from '@rdlc-designer/contracts';
import type { DocumentIndex } from '../index/DocumentIndex.js';
import type { DocumentChange, RdlcNode } from '../tree/RdlcNode.js';
import type { InternalCommand } from './internal.js';

/** Contexto de edición: el árbol + índice por nombre. */
export interface CommandContext {
  readonly root: RdlcNode;
  readonly index: DocumentIndex;
}

/** Comando que se puede aplicar: público (IPC) o interno. */
export type DomainCommand = RdlcCommand | InternalCommand;

/** Valores normalizados de un elemento tras aplicar un comando. */
export interface AppliedEntry {
  id: string;
  values: Record<string, unknown>;
}

/** Resultado de aplicar un comando. */
export interface CommandOutcome {
  /** Valores normalizados por el dominio (el front reconcilia su optimismo). */
  readonly applied?: AppliedEntry[];
  /**
   * Nombre del item creado por el comando (`insertItem`/`duplicateItem`/
   * `insertClone`): el front lo usa para seleccionarlo sin adivinar.
   */
  readonly createdId?: string;
  /** Ids creados por un `batch` (varios duplicados/pegados en un paso). */
  readonly createdIds?: string[];
  /** Pegado de celdas: cuántas entradas se pegaron de las copiadas (`done`/`total`). */
  readonly cells?: { done: number; total: number };
  /**
   * true si el comando tocó partes del documento que `applied` no puede
   * expresar (p. ej. los `<Style>` de párrafos/runs al limpiar overrides) y el
   * front necesita una proyección completa para no quedarse con datos viejos.
   */
  readonly snapshotOut?: boolean;
}

/** Resultado de `applyCommand`: lo del comando más el cambio registrado. */
export type AppliedCommand = CommandOutcome & { readonly change: DocumentChange };
