import type { Length, ProjectionDto } from '@rdlc-designer/contracts';
import { useEffect, useRef, useState } from 'react';
import { toCm } from '@/lib/projection';
import type { ReportPropertiesFormProps } from './ReportPropertiesForm';

export const PAPER_PRESETS: { name: string; width: number; height: number }[] = [
  { name: 'Letter', width: 21.59, height: 27.94 },
  { name: 'Tabloid', width: 27.94, height: 43.18 },
  { name: 'Legal', width: 21.59, height: 35.56 },
  { name: 'Statement', width: 13.97, height: 21.59 },
  { name: 'Executive', width: 18.41, height: 26.67 },
  { name: 'A3', width: 29.7, height: 42 },
  { name: 'A4', width: 21, height: 29.7 },
  { name: 'A5', width: 14.8, height: 21 },
  { name: 'A6', width: 10.5, height: 14.8 },
  { name: '215 x 330', width: 21.5, height: 33 },
  { name: '9 x 11', width: 22.86, height: 27.94 },
  { name: 'B4', width: 25, height: 35.3 },
  { name: '5 x 7', width: 12.7, height: 17.78 },
  { name: 'B6', width: 12.5, height: 17.6 },
  { name: '8 x 10', width: 20.32, height: 25.4 },
  { name: 'Postcard', width: 10.16, height: 15.24 },
  { name: 'Oversized A4', width: 22.7, height: 31.7 },
];

const PAPER_TOLERANCE_CM = 0.05;

const DEFAULT_BAND_CM = 1.25;

function paperNameFor(width: number, height: number): string {
  const landscape = width > height;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= PAPER_TOLERANCE_CM;
  const preset = PAPER_PRESETS.find((candidate) =>
    landscape
      ? near(width, candidate.height) && near(height, candidate.width)
      : near(width, candidate.width) && near(height, candidate.height),
  );
  return preset?.name ?? 'custom';
}

function cmLength(value: number): Length {
  return { value: Math.round(value * 10000) / 10000, unit: 'cm' };
}

export interface BandDraft {
  present: boolean;
  height: number;
  first: boolean;
  last: boolean;
}

export type MarginSide = 'top' | 'bottom' | 'left' | 'right';

type PageDraftActions = Pick<
  ReportPropertiesFormProps,
  | 'onSetPageSize'
  | 'onSetPageMargins'
  | 'onSetRegionHeight'
  | 'onSetSectionWidth'
  | 'onSetHeaderFooterOptions'
  | 'onSetRegionPresent'
>;

export function usePageDraft(projection: ProjectionDto, actions: PageDraftActions) {
  const [width, setWidth] = useState(() => toCm(projection.page.width));
  const [height, setHeight] = useState(() => toCm(projection.page.height));
  const [margins, setMargins] = useState(() => ({
    top: toCm(projection.page.margins.top),
    bottom: toCm(projection.page.margins.bottom),
    left: toCm(projection.page.margins.left),
    right: toCm(projection.page.margins.right),
  }));
  const initialPresent = useRef({
    header: projection.page.header.present !== false,
    footer: projection.page.footer.present !== false,
  }).current;
  const appliedHeights = useRef({
    header: toCm(projection.page.header.height),
    footer: toCm(projection.page.footer.height),
  }).current;
  const [header, setHeader] = useState<BandDraft>(() => ({
    present: initialPresent.header,
    height: initialPresent.header
      ? appliedHeights.header
      : Math.max(appliedHeights.header, DEFAULT_BAND_CM),
    first: projection.page.header.printOnFirstPage ?? true,
    last: projection.page.header.printOnLastPage ?? true,
  }));
  const [footer, setFooter] = useState<BandDraft>(() => ({
    present: initialPresent.footer,
    height: initialPresent.footer
      ? appliedHeights.footer
      : Math.max(appliedHeights.footer, DEFAULT_BAND_CM),
    first: projection.page.footer.printOnFirstPage ?? true,
    last: projection.page.footer.printOnLastPage ?? true,
  }));
  const [bodyHeight, setBodyHeight] = useState(() => toCm(projection.page.body.height));
  const [bodyWidth, setBodyWidth] = useState(() => toCm(projection.page.body.width));
  const [applyRequest, setApplyRequest] = useState(0);

  const landscape = width > height;
  const selectedPaper = paperNameFor(width, height);

  const setOrientation = (nextLandscape: boolean): void => {
    if (nextLandscape === landscape) return;
    setWidth(height);
    setHeight(width);
  };

  const selectPaper = (name: string): void => {
    const preset = PAPER_PRESETS.find((candidate) => candidate.name === name);
    if (!preset) return;
    setWidth(landscape ? preset.height : preset.width);
    setHeight(landscape ? preset.width : preset.height);
  };

  const applyPage = (): void => {
    actions.onSetPageSize(cmLength(width), cmLength(height));
    actions.onSetPageMargins({
      top: cmLength(margins.top),
      bottom: cmLength(margins.bottom),
      left: cmLength(margins.left),
      right: cmLength(margins.right),
    });
    if (header.present !== initialPresent.header) {
      actions.onSetRegionPresent('pageHeader', header.present);
      initialPresent.header = header.present;
    }
    if (footer.present !== initialPresent.footer) {
      actions.onSetRegionPresent('pageFooter', footer.present);
      initialPresent.footer = footer.present;
    }
    if (header.present) {
      if (header.height !== appliedHeights.header) {
        actions.onSetRegionHeight('pageHeader', cmLength(header.height));
        appliedHeights.header = header.height;
      }
      actions.onSetHeaderFooterOptions('pageHeader', {
        printOnFirstPage: header.first,
        printOnLastPage: header.last,
      });
    }
    if (footer.present) {
      if (footer.height !== appliedHeights.footer) {
        actions.onSetRegionHeight('pageFooter', cmLength(footer.height));
        appliedHeights.footer = footer.height;
      }
      actions.onSetHeaderFooterOptions('pageFooter', {
        printOnFirstPage: footer.first,
        printOnLastPage: footer.last,
      });
    }
    actions.onSetSectionWidth(cmLength(bodyWidth));
    actions.onSetRegionHeight('body', cmLength(bodyHeight));
  };

  const applyPageRef = useRef(applyPage);
  useEffect(() => {
    applyPageRef.current = applyPage;
  });
  useEffect(() => {
    if (applyRequest > 0) applyPageRef.current();
  }, [applyRequest]);

  return {
    width,
    height,
    setWidth,
    setHeight,
    margins,
    setMargin: (side: MarginSide, value: number): void =>
      setMargins((current) => ({ ...current, [side]: value })),
    header,
    footer,
    patchHeader: (patch: Partial<BandDraft>): void =>
      setHeader((current) => ({ ...current, ...patch })),
    patchFooter: (patch: Partial<BandDraft>): void =>
      setFooter((current) => ({ ...current, ...patch })),
    bodyWidth,
    bodyHeight,
    setBodyWidth,
    setBodyHeight,
    landscape,
    selectedPaper,
    setOrientation,
    selectPaper,
    applyPage,
    requestApply: (): void => setApplyRequest((request) => request + 1),
  };
}
