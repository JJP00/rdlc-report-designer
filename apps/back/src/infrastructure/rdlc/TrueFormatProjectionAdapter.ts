import type {
  CodeFunctionDto,
  ItemDto,
  ItemPageBreak,
  Length,
  TablixFilterDto,
  ParagraphDto,
  ProjectionDto,
  RegionDto,
  ReportMetaDto,
  StyleDto,
  TablixBreakLocation,
  TablixCellDto,
  TablixDto,
  TablixHeaderBandDto,
  TablixHeadersDto,
  TablixMemberDto,
  TablixSortDto,
  TextboxDto,
} from '@rdlc-designer/contracts';
import type {
  RdlcProjectionInput,
  RdlcProjectionPort,
} from '../../application/ports/out/RdlcProjectionPort.js';
import { readGeometry } from '../../domain/document/geometry/geometry.js';
import { parseLength, toCm } from '../../domain/document/style/Length.js';
import { readStyle } from '../../domain/document/style/readStyle.js';
import {
  cellContent,
  memberChildren,
  positionedCells,
  tablixColumns,
  tablixHierarchy,
  tablixRows,
  type PositionedCell,
} from '../../domain/document/tablix/tablixParts.js';
import type { RdlcNode } from '../../domain/document/tree/RdlcNode.js';

const DEFAULT_WIDTH: Length = { value: 21, unit: 'cm' };
const DEFAULT_HEIGHT: Length = { value: 29.7, unit: 'cm' };
const DEFAULT_MARGIN_V: Length = { value: 2.5, unit: 'cm' };
const DEFAULT_MARGIN_H: Length = { value: 1.9, unit: 'cm' };
const ZERO: Length = { value: 0, unit: 'cm' };

interface ItemBaseOut {
  id: string;
  top: Length;
  left: Length;
  width: Length;
  height: Length;
  zIndex?: number;
  hidden?: boolean | string;
  pageBreak?: ItemPageBreak;
  style?: StyleDto;
}

interface GeometryFallback {
  top: Length;
  left: Length;
  width: Length;
  height: Length;
}

export class TrueFormatProjectionAdapter implements RdlcProjectionPort {
  private unknownCounter = 0;

  project(input: RdlcProjectionInput): ProjectionDto {
    const root = input.document.root;
    const section = root.child('ReportSections')?.child('ReportSection');
    const bodyEl = section?.child('Body');
    const pageEl = section?.child('Page');
    const headerEl = pageEl?.child('PageHeader');
    const footerEl = pageEl?.child('PageFooter');

    const pageWidth = this.length(textOf(pageEl?.child('PageWidth')), DEFAULT_WIDTH);
    const pageHeight = this.length(textOf(pageEl?.child('PageHeight')), DEFAULT_HEIGHT);
    const sectionWidth = this.length(textOf(section?.child('Width')), pageWidth);

    const page = {
      width: pageWidth,
      height: pageHeight,
      margins: {
        top: this.length(textOf(pageEl?.child('TopMargin')), DEFAULT_MARGIN_V),
        bottom: this.length(textOf(pageEl?.child('BottomMargin')), DEFAULT_MARGIN_V),
        left: this.length(textOf(pageEl?.child('LeftMargin')), DEFAULT_MARGIN_H),
        right: this.length(textOf(pageEl?.child('RightMargin')), DEFAULT_MARGIN_H),
      },
      header: this.region(headerEl, sectionWidth, headerEl !== undefined),
      body: this.region(bodyEl, sectionWidth, true),
      footer: this.region(footerEl, sectionWidth, footerEl !== undefined),
    };

    return {
      sessionId: input.sessionId,
      version: input.version,
      reportName: baseName(input.filePath),
      meta: this.meta(root),
      page,
    };
  }

  private region(el: RdlcNode | undefined, width: Length, present: boolean): RegionDto {
    return {
      width,
      height: this.length(textOf(el?.child('Height'))),
      items: this.items(el?.child('ReportItems')),
      printOnFirstPage: this.bool(textOf(el?.child('PrintOnFirstPage'))),
      printOnLastPage: this.bool(textOf(el?.child('PrintOnLastPage'))),
      present,
    };
  }

  private items(container: RdlcNode | undefined, fallback?: GeometryFallback): ItemDto[] {
    if (!container) return [];
    return container
      .children()
      .map((c) => this.item(c, fallback))
      .filter((i): i is ItemDto => i !== null);
  }

  private item(el: RdlcNode, fallback?: GeometryFallback): ItemDto | null {
    const declared = readGeometry(el);
    const geometry: GeometryFallback = {
      top: declared.top ?? fallback?.top ?? ZERO,
      left: declared.left ?? fallback?.left ?? ZERO,
      width: declared.width ?? fallback?.width ?? ZERO,
      height: declared.height ?? fallback?.height ?? ZERO,
    };
    const breakLocation = textOf(el.child('PageBreak')?.child('BreakLocation'));
    const base: ItemBaseOut = {
      id: el.attribute('Name') ?? `${el.tagName}__${(this.unknownCounter += 1)}`,
      ...geometry,
      zIndex: this.int(textOf(el.child('ZIndex'))),
      hidden: this.hidden(el),
      ...(isItemPageBreak(breakLocation) ? { pageBreak: breakLocation } : {}),
      style: this.style(el.child('Style')),
    };

    switch (el.tagName) {
      case 'Textbox':
        return this.textbox(el, base);
      case 'Rectangle':
        return {
          ...base,
          kind: 'rectangle',
          children: this.items(el.child('ReportItems'), {
            top: ZERO,
            left: ZERO,
            width: geometry.width,
            height: geometry.height,
          }),
          ...this.optionalBool(el, 'KeepTogether', 'keepTogether'),
        };
      case 'Line':
        return { ...base, kind: 'line' };
      case 'Image': {
        const source = textOf(el.child('Source'));
        const sourceKind =
          source === 'External' || source === 'Embedded' || source === 'Database'
            ? source
            : undefined;
        return {
          ...base,
          kind: 'image',
          ...(sourceKind ? { source: sourceKind } : {}),
          value: textOf(el.child('Value')),
          mimeType: textOf(el.child('MIMEType')),
          sizing: textOf(el.child('Sizing')),
        };
      }
      case 'Tablix':
        return this.tablix(el, base);
      default:
        return { ...base, kind: 'unknown', tagName: el.tagName, path: el.tagName };
    }
  }

  private textbox(el: RdlcNode, base: ItemBaseOut): TextboxDto {
    return {
      ...base,
      kind: 'textbox',
      paragraphs: this.paragraphs(el),
      canGrow: this.bool(textOf(el.child('CanGrow'))),
      keepTogether: this.bool(textOf(el.child('KeepTogether'))),
    };
  }

  private paragraphs(el: RdlcNode): ParagraphDto[] {
    const container = el.child('Paragraphs');
    if (!container) return [];
    return container.children('Paragraph').map((p) => {
      const style: StyleDto = { ...(this.style(p.child('Style')) ?? {}) };
      const listStyle = textOf(p.child('ListStyle'));
      if (listStyle === 'None' || listStyle === 'Bulleted' || listStyle === 'Numbered') {
        style.listStyle = listStyle;
      }
      return {
        style: Object.keys(style).length > 0 ? style : undefined,
        runs: (p.child('TextRuns')?.children('TextRun') ?? []).map((run) => {
          const label = textOf(run.child('Label'));
          return {
            value: textOf(run.child('Value')) ?? '',
            ...(label !== undefined ? { label } : {}),
            style: this.style(run.child('Style')),
          };
        }),
      };
    });
  }

  private tablix(el: RdlcNode, base: ItemBaseOut): TablixDto {
    const columns = tablixColumns(el).map((col) => this.length(textOf(col.child('Width'))));
    const rowEls = tablixRows(el);
    const rowHeights = rowEls.map((row) => this.length(textOf(row.child('Height'))));

    const rows = rowEls.map((rowEl, rowIndex) => ({
      height: rowHeights[rowIndex] ?? ZERO,
      cells: positionedCells(rowEl, columns.length)
        .filter((entry) => !entry.placeholder)
        .map((entry) => this.tablixCell(entry, rowIndex, columns, rowHeights)),
    }));

    const row = this.tablixMembers(tablixHierarchy(el, 'row'));
    const column = this.tablixMembers(tablixHierarchy(el, 'column'));
    this.inferTotals(row.leaves, rowEls);

    const headers = this.tablixHeaders(el, columns, rowHeights);
    const filters = this.tablixFilters(el.child('Filters'));

    return {
      ...base,
      kind: 'tablix',
      body: { columns, rows },
      rowHierarchy: row.members,
      columnHierarchy: column.members,
      ...(headers ? { headers } : {}),
      ...(filters.length > 0 ? { filters } : {}),
      ...this.optionalBool(el, 'KeepTogether', 'keepTogether'),
      ...this.optionalBool(el, 'RepeatColumnHeaders', 'repeatColumnHeaders'),
      ...this.optionalBool(el, 'RepeatRowHeaders', 'repeatRowHeaders'),
      ...this.optionalText(el, 'NoRowsMessage', 'noRowsMessage'),
    };
  }

  private tablixFilters(el: RdlcNode | undefined): TablixFilterDto[] {
    const filters: TablixFilterDto[] = [];
    for (const filter of el?.children('Filter') ?? []) {
      const operator = textOf(filter.child('Operator'));
      const known = TABLIX_FILTER_OPERATORS.find((value) => value === operator);
      if (!known) continue;
      filters.push({
        expression: textOf(filter.child('FilterExpression')) ?? '',
        operator: known,
        values: (filter.child('FilterValues')?.children('FilterValue') ?? []).map(
          (value) => textOf(value) ?? '',
        ),
      });
    }
    return filters;
  }

  private tablixHeaders(
    el: RdlcNode,
    columns: Length[],
    rows: Length[],
  ): TablixHeadersDto | undefined {
    const columnBands = rawHeaderBands(tablixHierarchy(el, 'column'));
    const rowBands = rawHeaderBands(tablixHierarchy(el, 'row'));
    const offsetTop = sumLengths(columnBands.map((band) => band.size));
    const offsetLeft = sumLengths(rowBands.map((band) => band.size));

    let bandTop = ZERO;
    const columnDtos: TablixHeaderBandDto[] = columnBands.map((band) => {
      const top = bandTop;
      bandTop = addLengths(bandTop, band.size);
      return {
        size: band.size,
        cells: band.cells.map((cell) =>
          cell.content
            ? this.item(cell.content, {
                top,
                left: addLengths(offsetLeft, sumLengths(columns.slice(0, cell.start))),
                width: sumLengths(columns.slice(cell.start, cell.start + cell.span)),
                height: band.size,
              })
            : null,
        ),
        members: band.cells.map((cell) => ({
          path: cell.path,
          start: cell.start,
          span: cell.span,
        })),
      };
    });

    let bandLeft = ZERO;
    const rowDtos: TablixHeaderBandDto[] = rowBands.map((band) => {
      const left = bandLeft;
      bandLeft = addLengths(bandLeft, band.size);
      return {
        size: band.size,
        cells: band.cells.map((cell) =>
          cell.content
            ? this.item(cell.content, {
                top: addLengths(offsetTop, sumLengths(rows.slice(0, cell.start))),
                left,
                width: band.size,
                height: sumLengths(rows.slice(cell.start, cell.start + cell.span)),
              })
            : null,
        ),
        members: band.cells.map((cell) => ({
          path: cell.path,
          start: cell.start,
          span: cell.span,
        })),
      };
    });

    const corner = this.tablixCorner(el.child('TablixCorner'), columnBands, rowBands);

    if (columnDtos.length === 0 && rowDtos.length === 0 && corner.length === 0) return undefined;
    return {
      offset: { top: offsetTop, left: offsetLeft },
      columns: columnDtos,
      rows: rowDtos,
      corner,
    };
  }

  private tablixCorner(
    cornerEl: RdlcNode | undefined,
    columnBands: RawHeaderBand[],
    rowBands: RawHeaderBand[],
  ): (ItemDto | null)[][] {
    const cornerRows = cornerEl?.child('TablixCornerRows')?.children('TablixCornerRow') ?? [];
    return cornerRows.map((rowEl, row) =>
      rowEl.children('TablixCornerCell').map((cellEl, col) => {
        const content = cellContent(cellEl.child('CellContents'));
        if (!content) return null;
        const columnBand = columnBands[row];
        const rowBand = rowBands[col];
        return this.item(content, {
          top: sumLengths(columnBands.slice(0, row).map((band) => band.size)),
          height: columnBand?.size ?? ZERO,
          left: sumLengths(rowBands.slice(0, col).map((band) => band.size)),
          width: rowBand?.size ?? ZERO,
        });
      }),
    );
  }

  private tablixMembers(container: RdlcNode | undefined): {
    members: TablixMemberDto[];
    leaves: { dto: TablixMemberDto; inGroup: boolean }[];
  } {
    if (!container) return { members: [], leaves: [] };

    const leaves: { dto: TablixMemberDto; inGroup: boolean }[] = [];
    const build = (parent: RdlcNode, path: number[], inGroup: boolean): TablixMemberDto[] =>
      memberChildren(parent).map((memberEl, index) => {
        const group = memberEl.child('Group');
        const expression = textOf(group?.child('GroupExpressions')?.child('GroupExpression'));
        const name = group?.attribute('Name');
        const nested = memberEl.child('TablixMembers');
        const childPath = [...path, index];
        const children = nested ? build(nested, childPath, inGroup || group !== undefined) : [];
        const hidden = textOf(memberEl.child('Visibility')?.child('Hidden'));
        const toggleItem = textOf(memberEl.child('Visibility')?.child('ToggleItem'));
        const sortExpressions = this.memberSortExpressions(memberEl);
        const pageBreaks = this.memberPageBreaks(group);
        const resetPageNumber = this.memberResetPageNumber(group);
        const pageName = textOf(group?.child('PageName'));
        const repeatOnNewPage = textOf(memberEl.child('RepeatOnNewPage'));
        const keepWithGroup = textOf(memberEl.child('KeepWithGroup'));
        const keepTogether = textOf(memberEl.child('KeepTogether'));
        const dto: TablixMemberDto = {
          path: childPath,
          total: 'none',
          children,
          ...(name !== undefined && name !== '' ? { name } : {}),
          ...(expression !== undefined && expression !== '' ? { expression } : {}),
          ...(hidden !== undefined
            ? {
                hidden: hidden === 'true' ? true : hidden === 'false' ? false : hidden,
              }
            : {}),
          ...(sortExpressions.length > 0 ? { sortExpressions } : {}),
          ...(pageBreaks.length > 0 ? { pageBreaks } : {}),
          ...(resetPageNumber ? { resetPageNumber } : {}),
          ...(pageName !== undefined && pageName !== '' ? { pageName } : {}),
          ...(toggleItem !== undefined && toggleItem !== '' ? { toggleItem } : {}),
          ...(repeatOnNewPage !== undefined ? { repeatOnNewPage: repeatOnNewPage === 'true' } : {}),
          ...(keepWithGroup === 'Before' || keepWithGroup === 'After' || keepWithGroup === 'None'
            ? { keepWithGroup }
            : {}),
          ...(keepTogether !== undefined ? { keepTogether: keepTogether === 'true' } : {}),
        };
        if (children.length === 0) {
          leaves.push({ dto, inGroup: inGroup || group !== undefined });
        }
        return dto;
      });

    return { members: build(container, [], false), leaves };
  }

  private memberSortExpressions(memberEl: RdlcNode): TablixSortDto[] {
    return (memberEl.child('SortExpressions')?.children('SortExpression') ?? [])
      .map((sort) => {
        const value = textOf(sort.child('Value')) ?? '';
        const direction = textOf(sort.child('Direction'));
        return {
          value,
          ...(direction === 'Descending' ? { direction: 'Descending' as const } : {}),
        };
      })
      .filter((sort) => sort.value !== '');
  }

  private memberPageBreaks(group: RdlcNode | undefined): TablixBreakLocation[] {
    const found = new Set<TablixBreakLocation>();
    for (const pageBreak of group?.children('PageBreak') ?? []) {
      const location = textOf(pageBreak.child('BreakLocation'));
      if (location === 'StartAndEnd') {
        found.add('Between');
        found.add('Start');
        found.add('End');
      } else if (location === 'Start' || location === 'End') {
        found.add('Between');
        found.add(location);
      } else if (location === 'Between') {
        found.add(location);
      }
    }
    return ['Between', 'Start', 'End'].filter((value): value is TablixBreakLocation =>
      found.has(value as TablixBreakLocation),
    );
  }

  private memberResetPageNumber(group: RdlcNode | undefined): boolean {
    return (group?.children('PageBreak') ?? []).some(
      (pageBreak) => textOf(pageBreak.child('ResetPageNumber')) === 'true',
    );
  }

  private inferTotals(
    leaves: { dto: TablixMemberDto; inGroup: boolean }[],
    rowEls: RdlcNode[],
  ): void {
    leaves.forEach((leaf, index) => {
      if (leaf.inGroup) return;
      const rowEl = rowEls[index];
      if (!rowEl || !rowHasAggregate(rowEl)) return;
      if (leaves[index - 1]?.inGroup) leaf.dto.total = 'after';
      else if (leaves[index + 1]?.inGroup) leaf.dto.total = 'before';
    });
  }

  private tablixCell(
    entry: PositionedCell,
    rowIndex: number,
    columns: Length[],
    rowHeights: Length[],
  ): TablixCellDto {
    const { cell: cellEl, col, colSpan, rowSpan } = entry;
    const width = this.spanWidth(columns, col, colSpan);
    const height = this.spanHeight(rowHeights, rowIndex, rowSpan);
    const contentEl = cellContent(cellEl.child('CellContents'));

    const cell: TablixCellDto = {
      content: contentEl ? this.item(contentEl, { top: ZERO, left: ZERO, width, height }) : null,
    };
    if (colSpan > 1) cell.colSpan = colSpan;
    if (rowSpan > 1) cell.rowSpan = rowSpan;
    return cell;
  }

  private spanWidth(columns: Length[], columnIndex: number, colSpan: number): Length {
    const slice = columns.slice(columnIndex, columnIndex + colSpan);
    if (slice.length > 0) return sumLengths(slice);
    return columns[columns.length - 1] ?? ZERO;
  }

  private spanHeight(rowHeights: Length[], rowIndex: number, rowSpan: number): Length {
    const slice = rowHeights.slice(rowIndex, rowIndex + rowSpan);
    if (slice.length > 0) return sumLengths(slice);
    return rowHeights[rowHeights.length - 1] ?? ZERO;
  }

  private meta(root: RdlcNode): ReportMetaDto {
    const fields: { name: string; dataType?: string }[] = [];
    for (const dataSet of root.child('DataSets')?.children('DataSet') ?? []) {
      for (const field of dataSet.child('Fields')?.children('Field') ?? []) {
        const name = field.attribute('Name');
        if (!name) continue;
        const dataType = field.attribute('rd:TypeName') ?? textOf(field.child('rd:TypeName'));
        fields.push(dataType ? { name, dataType } : { name });
      }
    }

    const parameters: ReportMetaDto['parameters'] = [];
    for (const param of root.child('ReportParameters')?.children('ReportParameter') ?? []) {
      const name = param.attribute('Name');
      if (!name) continue;
      parameters.push({
        name,
        dataType: textOf(param.child('DataType')),
        prompt: textOf(param.child('Prompt')),
        default: textOf(param.child('DefaultValue')?.child('Values')?.child('Value')),
      });
    }

    const embeddedImages: NonNullable<ReportMetaDto['embeddedImages']> = [];
    for (const image of root.child('EmbeddedImages')?.children('EmbeddedImage') ?? []) {
      const name = image.attribute('Name');
      if (!name) continue;
      const mimeType = textOf(image.child('MIMEType'));
      embeddedImages.push(mimeType ? { name, mimeType } : { name });
    }

    const code = textOf(root.child('Code')) ?? '';
    return {
      code: { text: code, functions: parseVbFunctions(code) },
      fields,
      parameters,
      embeddedImages,
    };
  }

  private length(raw: string | undefined, fallback: Length = ZERO): Length {
    return parseLength(raw) ?? fallback;
  }

  private int(raw: string | undefined): number | undefined {
    if (!raw) return undefined;
    const n = Number.parseInt(raw, 10);
    return Number.isNaN(n) ? undefined : n;
  }

  private bool(raw: string | undefined): boolean | undefined {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return undefined;
  }

  private optionalBool<K extends string>(
    el: RdlcNode,
    tag: string,
    key: K,
  ): Partial<Record<K, boolean>> {
    const value = this.bool(textOf(el.child(tag)));
    return value === undefined ? {} : ({ [key]: value } as Record<K, boolean>);
  }

  private optionalText<K extends string>(
    el: RdlcNode,
    tag: string,
    key: K,
  ): Partial<Record<K, string>> {
    const value = textOf(el.child(tag));
    return value === undefined ? {} : ({ [key]: value } as Record<K, string>);
  }

  private hidden(el: RdlcNode): boolean | string | undefined {
    const raw = textOf(el.child('Visibility')?.child('Hidden'));
    if (raw === undefined) return undefined;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return raw;
  }

  private imageSourceKind(
    source: string | undefined,
  ): 'External' | 'Embedded' | 'Database' | undefined {
    return source === 'External' || source === 'Embedded' || source === 'Database'
      ? source
      : undefined;
  }

  private style(el: RdlcNode | undefined): StyleDto | undefined {
    return el && readStyle(el);
  }
}

const TABLIX_FILTER_OPERATORS = [
  'Equal',
  'Like',
  'NotEqual',
  'GreaterThan',
  'GreaterThanOrEqual',
  'LessThan',
  'LessThanOrEqual',
  'TopN',
  'BottomN',
  'TopPercent',
  'BottomPercent',
  'In',
  'Between',
] as const;

function isItemPageBreak(value: string | undefined): value is ItemPageBreak {
  return (
    value === 'None' ||
    value === 'Start' ||
    value === 'End' ||
    value === 'StartAndEnd' ||
    value === 'Between'
  );
}

function textOf(el: RdlcNode | undefined): string | undefined {
  return el?.text();
}

function sumLengths(lengths: Length[]): Length {
  const cm = lengths.reduce((acc, length) => acc + toCm(length), 0);
  return { value: Number(cm.toFixed(6)), unit: 'cm' };
}

function addLengths(a: Length, b: Length): Length {
  return sumLengths([a, b]);
}

interface RawHeaderCell {
  path: number[];
  start: number;
  span: number;
  content: RdlcNode | undefined;
}

interface RawHeaderBand {
  depth: number;
  size: Length;
  cells: RawHeaderCell[];
}

function rawHeaderBands(container: RdlcNode | undefined): RawHeaderBand[] {
  if (!container) return [];

  const bands = new Map<number, RawHeaderBand>();
  let leaf = 0;

  const walk = (parent: RdlcNode, depth: number, path: number[]): void => {
    memberChildren(parent).forEach((member, index) => {
      const memberPath = [...path, index];
      const start = leaf;
      const nested = member.child('TablixMembers');
      if (nested) walk(nested, depth + 1, memberPath);
      else leaf += 1;

      const header = member.child('TablixHeader');
      const size = parseLength(textOf(header?.child('Size')));
      if (!header || !size) return;

      const band = bands.get(depth) ?? { depth, size, cells: [] };
      band.cells.push({
        path: memberPath,
        start,
        span: leaf - start,
        content: cellContent(header.child('CellContents')),
      });
      bands.set(depth, band);
    });
  };

  walk(container, 0, []);
  return [...bands.values()].sort((a, b) => a.depth - b.depth);
}

function baseName(filePath: string): string {
  const name = filePath.split(/[\\/]/).pop() ?? filePath;
  return name.replace(/\.(rdlc|rdl)$/i, '');
}

const AGGREGATE_RE = /^=\s*(Sum|Count|CountDistinct|Avg|Min|Max|First|Last|Aggregate)\s*\(/i;

function rowHasAggregate(row: RdlcNode): boolean {
  for (const child of row.children()) {
    if (child.tagName === 'Value') {
      const value = textOf(child);
      if (value !== undefined && AGGREGATE_RE.test(value)) return true;
    }
    if (rowHasAggregate(child)) return true;
  }
  return false;
}

function parseVbFunctions(code: string): CodeFunctionDto[] {
  const functions: CodeFunctionDto[] = [];
  const declaration =
    /^[^\S\r\n\u2028\u2029]*(?:(?:Public|Private|Protected|Friend)\s*)?(?:Shared\s+)?(?:Function|Sub)\s+([A-Za-z_]\w*)\s*\(/gm;
  let match: RegExpExecArray | null;
  while ((match = declaration.exec(code)) !== null) {
    const open = declaration.lastIndex;
    const close = code.indexOf(')', open);
    if (close === -1) break;
    declaration.lastIndex = close + 1;
    const name = match[1];
    if (!name) continue;
    const params = code
      .slice(open, close)
      .split(',')
      .map(
        (p) =>
          p
            .trim()
            .split(/\sAs\s/i)[0]
            ?.trimEnd()
            .replace(/^(?:ByVal|ByRef|Optional|ParamArray)\s+/i, '')
            .trim() ?? '',
      )
      .filter((p) => p.length > 0);
    functions.push(params.length > 0 ? { name, parameters: params } : { name });
  }
  return functions;
}
