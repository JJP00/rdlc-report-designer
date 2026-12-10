import type { RdlcCommand } from '@rdlc-designer/contracts';
import { right, left, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { insertCanonical } from '../geometry/geometry.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetItemOptionsCommand = Extract<RdlcCommand, { cmd: 'setItemOptions' }>;

const CAN_GROW_ITEMS = ['Textbox'];
const KEEP_TOGETHER_ITEMS = ['Textbox', 'Tablix', 'Rectangle'];
const TABLIX_ONLY_ITEMS = ['Tablix'];

export function applySetItemOptions(
  ctx: CommandContext,
  command: SetItemOptionsCommand,
): Either<DomainError, CommandOutcome> {
  const node = ctx.index.get(command.id);
  if (!node) return left(CommandRejectedError.of('itemMissing', { id: command.id }));

  const requested = [
    command.canGrow,
    command.keepTogether,
    command.repeatColumnHeaders,
    command.repeatRowHeaders,
    command.noRowsMessage,
  ];
  if (requested.every((value) => value === undefined)) {
    return left(CommandRejectedError.of('noOptionToChange'));
  }

  const unsupported =
    (command.canGrow !== undefined && !CAN_GROW_ITEMS.includes(node.tagName)) ||
    (command.keepTogether !== undefined && !KEEP_TOGETHER_ITEMS.includes(node.tagName)) ||
    (command.repeatColumnHeaders !== undefined && !TABLIX_ONLY_ITEMS.includes(node.tagName)) ||
    (command.repeatRowHeaders !== undefined && !TABLIX_ONLY_ITEMS.includes(node.tagName)) ||
    (command.noRowsMessage !== undefined && !TABLIX_ONLY_ITEMS.includes(node.tagName));
  if (unsupported) {
    return left(CommandRejectedError.of('itemOptionsUnsupported', { id: command.id }));
  }

  if (command.canGrow !== undefined) {
    applyFlag(node, 'CanGrow', command.canGrow);
  }
  if (command.keepTogether !== undefined) {
    applyFlag(node, 'KeepTogether', command.keepTogether);
  }
  if (command.repeatColumnHeaders !== undefined) {
    applyFlag(node, 'RepeatColumnHeaders', command.repeatColumnHeaders);
  }
  if (command.repeatRowHeaders !== undefined) {
    applyFlag(node, 'RepeatRowHeaders', command.repeatRowHeaders);
  }
  if (command.noRowsMessage !== undefined) {
    applyText(node, 'NoRowsMessage', command.noRowsMessage);
  }

  return right({ snapshotOut: true });
}

function applyFlag(
  parent: RdlcNode,
  tag: 'CanGrow' | 'KeepTogether' | 'RepeatColumnHeaders' | 'RepeatRowHeaders',
  value: boolean,
): void {
  applyText(parent, tag, value ? 'true' : undefined);
}

function applyText(parent: RdlcNode, tag: string, text: string | undefined): void {
  const existing = parent.child(tag);

  if (text === undefined || text === '') {
    existing?.remove();
    return;
  }

  if (existing) {
    if (existing.text() !== text) existing.setText(text);
    return;
  }
  insertCanonical(parent, tag, parent.createElement(tag, text));
}
