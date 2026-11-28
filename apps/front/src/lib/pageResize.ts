import type { PageDto } from '@rdlc-designer/contracts';
import { type Translator } from '@rdlc-designer/i18n';
import { toCm } from './projection';

export const MIN_SECTION_CM = 1;
export const MIN_CONTENT_CM = 1;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function snapCm(value: number, step: number): number {
  if (step <= 0) return round2(value);
  return round2(Math.round(value / step) * step);
}

export function bandHeightFrom(
  currentCm: number,
  deltaCm: number,
  minCm = 0,
  snapStepCm = 0.1,
): number {
  const wanted = snapCm(currentCm + deltaCm, snapStepCm);
  return Math.max(wanted, round2(minCm), 0);
}

export function bandContentMinCm(page: PageDto, region: 'header' | 'body' | 'footer'): number {
  let max = 0;
  for (const item of page[region].items) {
    max = Math.max(max, toCm(item.top) + toCm(item.height));
  }
  return max;
}

export function sectionWidthFrom(
  currentCm: number,
  deltaCm: number,
  maxCm: number,
  minCm = MIN_SECTION_CM,
  snapStepCm = 0.1,
): number {
  const wanted = snapCm(currentCm + deltaCm, snapStepCm);
  const floor = Math.max(MIN_SECTION_CM, round2(minCm));
  return Math.min(Math.max(wanted, floor), Math.max(floor, round2(maxCm)));
}

export function sectionContentMinCm(page: PageDto): number {
  let max = 0;
  for (const region of [page.header, page.body, page.footer]) {
    for (const item of region.items) {
      max = Math.max(max, toCm(item.left) + toCm(item.width));
    }
  }
  return max;
}

export function marginFromPointer(
  side: 'start' | 'end',
  pointerCm: number,
  sheetCm: number,
  snapStepCm = 0.1,
): number {
  const raw = side === 'start' ? pointerCm : sheetCm - pointerCm;
  return snapCm(raw, snapStepCm);
}

export function clampMargin(
  candidateCm: number,
  oppositeCm: number,
  sheetCm: number,
  minContentCm = MIN_CONTENT_CM,
): number {
  const max = Math.max(0, sheetCm - oppositeCm - minContentCm);
  return round2(Math.min(Math.max(candidateCm, 0), max));
}

export function formatCm(value: number): string {
  return `${Number(value.toFixed(2))} cm`;
}

export interface PageRulerSegment {
  key: string;
  from: number;
  to: number;
  kind: 'printable' | 'band';
  label: string;
}

function lengthToCm(length: { value: number; unit: string }): number {
  switch (length.unit) {
    case 'mm':
      return length.value / 10;
    case 'in':
      return length.value * 2.54;
    case 'pt':
      return (length.value * 2.54) / 72;
    default:
      return length.value;
  }
}

export function pageRulerSegments(
  page: {
    width: { value: number; unit: string };
    height: { value: number; unit: string };
    margins: {
      top: { value: number; unit: string };
      bottom: { value: number; unit: string };
      left: { value: number; unit: string };
      right: { value: number; unit: string };
    };
    header: { height: { value: number; unit: string } };
    footer: { height: { value: number; unit: string } };
  },
  axis: 'x' | 'y',
  t: Translator['t'],
): PageRulerSegment[] {
  const horizontal = axis === 'x';
  const sheet = lengthToCm(horizontal ? page.width : page.height);
  const start = lengthToCm(horizontal ? page.margins.left : page.margins.top);
  const end = sheet - lengthToCm(horizontal ? page.margins.right : page.margins.bottom);
  const segments: PageRulerSegment[] = [
    {
      key: 'printable',
      from: start,
      to: Math.max(start, end),
      kind: 'printable',
      label: t('lib.ruler.printable'),
    },
  ];

  if (!horizontal) {
    const header = lengthToCm(page.header.height);
    const footer = lengthToCm(page.footer.height);
    if (header > 0) {
      segments.push({
        key: 'header',
        from: start,
        to: start + header,
        kind: 'band',
        label: t('lib.ruler.header'),
      });
    }
    if (footer > 0) {
      segments.push({
        key: 'footer',
        from: Math.max(start, end - footer),
        to: Math.max(start, end),
        kind: 'band',
        label: t('lib.ruler.footer'),
      });
    }
  }

  return segments;
}
