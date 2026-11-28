import { parseLength, type Length } from '../style/Length.js';
import type { RdlcNode } from '../tree/RdlcNode.js';

export type RegionName = 'pageHeader' | 'body' | 'pageFooter';

export interface RegionBounds {
  width: Length;
  height: Length;
}

export interface DocumentBounds {
  header: RegionBounds;
  body: RegionBounds;
  footer: RegionBounds;
}

const DEFAULT_WIDTH: Length = { value: 21, unit: 'cm' };
const DEFAULT_HEIGHT: Length = { value: 29.7, unit: 'cm' };

function regionFor(tagName: string): RegionName | undefined {
  if (tagName === 'Body') return 'body';
  if (tagName === 'PageHeader') return 'pageHeader';
  if (tagName === 'PageFooter') return 'pageFooter';
  return undefined;
}

const REPORT_ITEM_TAGS = new Set([
  'Line',
  'Rectangle',
  'Textbox',
  'Image',
  'Subreport',
  'Chart',
  'GaugePanel',
  'Map',
  'Tablix',
  'CustomReportItem',
]);

export class DocumentIndex {
  private readonly byName = new Map<string, RdlcNode>();
  private readonly lowerNames = new Set<string>();
  private readonly regionByName = new Map<string, RegionName>();
  private readonly nestedNames = new Set<string>();
  private readonly boundsValue: DocumentBounds;

  private constructor(root: RdlcNode) {
    this.boundsValue = readBounds(root);
    const walk = (node: RdlcNode, region: RegionName | undefined, insideItem: boolean): void => {
      const effective = regionFor(node.tagName) ?? region;
      const name = REPORT_ITEM_TAGS.has(node.tagName) ? node.attribute('Name') : undefined;
      if (name) {
        this.byName.set(name, node);
        this.lowerNames.add(name.toLowerCase());
        if (effective) this.regionByName.set(name, effective);
        if (insideItem) this.nestedNames.add(name);
      }
      const childInsideItem = insideItem || name !== undefined;
      for (const child of node.children()) walk(child, effective, childInsideItem);
    };
    walk(root, undefined, false);
  }

  static build(root: RdlcNode): DocumentIndex {
    return new DocumentIndex(root);
  }

  get(name: string): RdlcNode | undefined {
    return this.byName.get(name);
  }

  has(name: string): boolean {
    return this.lowerNames.has(name.toLowerCase());
  }

  names(): string[] {
    return [...this.byName.keys()];
  }

  get size(): number {
    return this.byName.size;
  }

  regionOf(name: string): RegionName | undefined {
    return this.regionByName.get(name);
  }

  isNested(name: string): boolean {
    return this.nestedNames.has(name);
  }

  bounds(): DocumentBounds {
    return this.boundsValue;
  }

  boundsOf(name: string): RegionBounds | undefined {
    if (this.isNested(name)) return undefined;
    const region = this.regionOf(name) ?? 'body';
    const bounds = this.boundsValue;
    if (region === 'pageHeader') return bounds.header;
    if (region === 'pageFooter') return bounds.footer;
    return bounds.body;
  }
}

function readBounds(root: RdlcNode): DocumentBounds {
  const section = root.child('ReportSections')?.child('ReportSection');
  const page = section?.child('Page');

  const pageWidth = parseLength(page?.child('PageWidth')?.text()) ?? DEFAULT_WIDTH;
  const pageHeight = parseLength(page?.child('PageHeight')?.text()) ?? DEFAULT_HEIGHT;
  const bodyWidth = parseLength(section?.child('Width')?.text()) ?? pageWidth;
  const bodyHeight = parseLength(section?.child('Body')?.child('Height')?.text()) ?? pageHeight;

  return {
    header: {
      width: bodyWidth,
      height: parseLength(page?.child('PageHeader')?.child('Height')?.text()) ?? {
        value: 0,
        unit: 'cm',
      },
    },
    body: { width: bodyWidth, height: bodyHeight },
    footer: {
      width: bodyWidth,
      height: parseLength(page?.child('PageFooter')?.child('Height')?.text()) ?? {
        value: 0,
        unit: 'cm',
      },
    },
  };
}
