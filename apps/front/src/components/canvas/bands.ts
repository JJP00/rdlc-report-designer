import type { ProjectionDto, RegionDto } from '@rdlc-designer/contracts';
import { toPx } from './geometry';

export interface PaperLayout {
  sheetWidth: number;
  sheetHeight: number;
  marginLeft: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  reportWidth: number;
  bands: Band[];
}

export interface Band {
  key: 'header' | 'body' | 'footer';
  region: RegionDto;
  x: number;
  y: number;
  visible: boolean;
}

export function paperLayout(projection: ProjectionDto): PaperLayout {
  const sheetWidth = toPx(projection.page.width);
  const sheetHeight = toPx(projection.page.height);
  const marginLeft = toPx(projection.page.margins.left);
  const marginRight = toPx(projection.page.margins.right);
  const marginTop = toPx(projection.page.margins.top);
  const marginBottom = toPx(projection.page.margins.bottom);

  const reportWidth = Math.max(
    toPx(projection.page.header.width),
    toPx(projection.page.body.width),
    toPx(projection.page.footer.width),
  );

  const headerHeight = toPx(projection.page.header.height);
  const footerHeight = toPx(projection.page.footer.height);

  const bands: Band[] = [
    {
      key: 'header',
      region: projection.page.header,
      x: marginLeft,
      y: marginTop,
      visible: projection.page.header.present !== false && hasContent(projection.page.header),
    },
    {
      key: 'body',
      region: projection.page.body,
      x: marginLeft,
      y: marginTop + headerHeight,
      visible: true,
    },
    {
      key: 'footer',
      region: projection.page.footer,
      x: marginLeft,
      y: Math.max(marginTop + headerHeight, sheetHeight - marginBottom - footerHeight),
      visible: projection.page.footer.present !== false && hasContent(projection.page.footer),
    },
  ];

  return {
    sheetWidth,
    sheetHeight,
    marginLeft,
    marginTop,
    marginRight,
    marginBottom,
    reportWidth,
    bands,
  };
}

export function hasContent(region: RegionDto): boolean {
  return region.items.length > 0 || region.height.value > 0;
}

export function bandAt(layout: PaperLayout, x: number, y: number): Band | undefined {
  const hit = [...layout.bands]
    .reverse()
    .find(
      (candidate) =>
        candidate.visible &&
        x >= candidate.x &&
        x <= candidate.x + layout.reportWidth &&
        y >= candidate.y &&
        y <= candidate.y + toPx(candidate.region.height),
    );
  return hit ?? layout.bands.find((candidate) => candidate.key === 'body');
}
