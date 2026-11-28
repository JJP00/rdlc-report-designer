import type { RdlcCommand } from '@rdlc-designer/contracts';
import { left, right, type Either } from '../../../shared/either.js';
import { CommandRejectedError, type DomainError } from '../../../shared/domainError.js';
import { childOrCreate, insertCanonical, readLength } from '../geometry/geometry.js';
import { formatLength, fromCm, toCm, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';
import type { CommandContext, CommandOutcome } from './CommandContext.js';

export type SetRegionHeightCommand = Extract<RdlcCommand, { cmd: 'setRegionHeight' }>;
export type SetSectionWidthCommand = Extract<RdlcCommand, { cmd: 'setSectionWidth' }>;
export type SetHeaderFooterOptionsCommand = Extract<RdlcCommand, { cmd: 'setHeaderFooterOptions' }>;
export type SetRegionPresentCommand = Extract<RdlcCommand, { cmd: 'setRegionPresent' }>;

const DEFAULT_BAND_HEIGHT_CM = 1.25;

export function applySetRegionHeight(
  ctx: CommandContext,
  command: SetRegionHeightCommand,
): Either<DomainError, CommandOutcome> {
  const section = reportSection(ctx);
  if (!section) {
    return left(CommandRejectedError.of('reportSectionMissing'));
  }

  if (command.region === 'body') {
    const body = section.child('Body');
    if (!body) return left(CommandRejectedError.of('bodyMissing'));
    writeHeight(body, clampBandHeight(body, command.height));
    return right({});
  }

  const tag = regionTag(command.region);
  const page = childOrCreate(section, 'Page');
  const existing = page.child(tag);
  if (existing) {
    writeHeight(existing, clampBandHeight(existing, command.height));
  } else {
    const created = page.createElement(tag);
    created.appendChild(created.createElement('Height', formatLength(command.height)));
    insertCanonical(page, tag, created);
  }
  return right({});
}

function clampBandHeight(region: RdlcNode, height: Length): Length {
  const contentCm = bandContentBottomCm(region);
  return contentCm > toCm(height) ? fromCm(contentCm) : height;
}

function bandContentBottomCm(region: RdlcNode): number {
  const zero: Length = { value: 0, unit: 'cm' };
  let max = 0;
  for (const item of region.child('ReportItems')?.children() ?? []) {
    const top = toCm(readLength(item, 'Top') ?? zero);
    const height = toCm(readLength(item, 'Height') ?? zero);
    max = Math.max(max, top + height);
  }
  return max;
}

export function applySetSectionWidth(
  ctx: CommandContext,
  command: SetSectionWidthCommand,
): Either<DomainError, CommandOutcome> {
  const section = reportSection(ctx);
  if (!section) {
    return left(CommandRejectedError.of('reportSectionMissing'));
  }

  const contentCm = contentRightCm(section);
  const width: Length = contentCm > toCm(command.width) ? fromCm(contentCm) : command.width;

  const existing = section.child('Width');
  const next = formatLength(width);
  if (!existing) {
    insertCanonical(section, 'Width', section.createElement('Width', next));
  } else if (existing.text() !== next) {
    existing.setText(next);
  }
  return right({});
}

function contentRightCm(section: RdlcNode): number {
  const zero: Length = { value: 0, unit: 'cm' };
  const containers = [
    section.child('Body')?.child('ReportItems'),
    section.child('Page')?.child('PageHeader')?.child('ReportItems'),
    section.child('Page')?.child('PageFooter')?.child('ReportItems'),
  ];

  let max = 0;
  for (const container of containers) {
    for (const item of container?.children() ?? []) {
      const left = toCm(readLength(item, 'Left') ?? zero);
      const width = toCm(readLength(item, 'Width') ?? zero);
      max = Math.max(max, left + width);
    }
  }
  return max;
}

function writeHeight(container: RdlcNode, height: Length): void {
  const existing = container.child('Height');
  const next = formatLength(height);
  if (!existing) {
    insertCanonical(container, 'Height', container.createElement('Height', next));
  } else if (existing.text() !== next) {
    existing.setText(next);
  }
}

export function applySetRegionPresent(
  ctx: CommandContext,
  command: SetRegionPresentCommand,
): Either<DomainError, CommandOutcome> {
  const section = reportSection(ctx);
  if (!section) {
    return left(CommandRejectedError.of('reportSectionMissing'));
  }

  const tag = regionTag(command.region);
  const page = command.present ? childOrCreate(section, 'Page') : section.child('Page');
  if (!page) return right({ snapshotOut: true });
  const existing = page.child(tag);

  if (!command.present) {
    existing?.remove();
  } else if (!existing) {
    const created = page.createElement(tag);
    created.appendChild(
      created.createElement('Height', formatLength(fromCm(DEFAULT_BAND_HEIGHT_CM))),
    );
    insertCanonical(page, tag, created);
  }
  return right({ snapshotOut: true });
}

export function applySetHeaderFooterOptions(
  ctx: CommandContext,
  command: SetHeaderFooterOptionsCommand,
): Either<DomainError, CommandOutcome> {
  if (command.printOnFirstPage === undefined && command.printOnLastPage === undefined) {
    return left(CommandRejectedError.of('noOptionToChange'));
  }

  const section = reportSection(ctx);
  if (!section) {
    return left(CommandRejectedError.of('reportSectionMissing'));
  }

  const page = childOrCreate(section, 'Page');
  const region = childOrCreate(page, regionTag(command.region));
  if (command.printOnFirstPage !== undefined) {
    writeFlag(region, 'PrintOnFirstPage', command.printOnFirstPage);
  }
  if (command.printOnLastPage !== undefined) {
    writeFlag(region, 'PrintOnLastPage', command.printOnLastPage);
  }

  return right({ snapshotOut: true });
}

function regionTag(region: 'pageHeader' | 'pageFooter'): 'PageHeader' | 'PageFooter' {
  return region === 'pageHeader' ? 'PageHeader' : 'PageFooter';
}

function reportSection(ctx: CommandContext): RdlcNode | undefined {
  return ctx.root.child('ReportSections')?.child('ReportSection');
}

function writeFlag(
  region: RdlcNode,
  tag: 'PrintOnFirstPage' | 'PrintOnLastPage',
  value: boolean,
): void {
  const existing = region.child(tag);
  if (!existing) {
    insertCanonical(region, tag, region.createElement(tag, String(value)));
  } else if (existing.text() !== String(value)) {
    existing.setText(String(value));
  }
}
