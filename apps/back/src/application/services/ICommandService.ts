import type { CommandResult, RdlcCommand, ScopeRef } from '@rdlc-designer/contracts';
import type { Either } from '../../shared/either.js';
import type { DomainError } from '../../shared/domainError.js';

export const COMMAND_SERVICE = Symbol('ICommandService');

export interface ICommandService {
  execute(sessionId: string, command: RdlcCommand): Either<DomainError, CommandResult>;
  undo(sessionId: string): Either<DomainError, CommandResult>;
  redo(sessionId: string): Either<DomainError, CommandResult>;
  copy(sessionId: string, ids: string[]): Either<DomainError, CommandResult>;
  cut(sessionId: string, ids: string[]): Either<DomainError, CommandResult>;
  paste(sessionId: string, scope: ScopeRef, index: number): Either<DomainError, CommandResult>;
  copyCells(
    sessionId: string,
    id: string,
    cells: { row: number; col: number }[],
  ): Either<DomainError, CommandResult>;
  pasteCells(
    sessionId: string,
    id: string,
    row: number,
    col: number,
  ): Either<DomainError, CommandResult>;
  drop(sessionId: string): void;
}
