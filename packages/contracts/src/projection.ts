import { z } from 'zod';
import type { Length } from './common.js';
import { lengthSchema } from './common.js';
import type { StyleDto } from './style.js';
import { styleSchema } from './style.js';

export const textRunSchema = z.object({
  value: z.string(),
  label: z.string().optional(),
  style: styleSchema.optional(),
});
export type TextRunDto = z.infer<typeof textRunSchema>;

export const paragraphSchema = z.object({
  runs: z.array(textRunSchema),
  style: styleSchema.optional(),
});
export type ParagraphDto = z.infer<typeof paragraphSchema>;

export const itemPageBreakSchema = z.enum(['None', 'Start', 'End', 'StartAndEnd', 'Between']);
export type ItemPageBreak = z.infer<typeof itemPageBreakSchema>;

export interface ItemBaseDto {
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

export const itemBaseShape = {
  id: z.string().min(1),
  top: lengthSchema,
  left: lengthSchema,
  width: lengthSchema,
  height: lengthSchema,
  zIndex: z.number().int().optional(),
  hidden: z.union([z.boolean(), z.string()]).optional(),
  pageBreak: itemPageBreakSchema.optional(),
  style: styleSchema.optional(),
} as const;

export interface TextboxDto extends ItemBaseDto {
  kind: 'textbox';
  paragraphs: ParagraphDto[];
  canGrow?: boolean;
  keepTogether?: boolean;
}

export interface RectangleDto extends ItemBaseDto {
  kind: 'rectangle';
  children: ItemDto[];
  keepTogether?: boolean;
}

export interface LineDto extends ItemBaseDto {
  kind: 'line';
}

export interface ImageDto extends ItemBaseDto {
  kind: 'image';
  source?: string;
  value?: string;
  mimeType?: string;
  sizing?: string;
}

export interface UnknownItemDto extends ItemBaseDto {
  kind: 'unknown';
  tagName: string;
  path: string;
}

export type ItemDto = TextboxDto | RectangleDto | LineDto | ImageDto | TablixDto | UnknownItemDto;

export const textboxSchema: z.ZodType<TextboxDto> = z.object({
  kind: z.literal('textbox'),
  ...itemBaseShape,
  paragraphs: z.array(paragraphSchema),
  canGrow: z.boolean().optional(),
  keepTogether: z.boolean().optional(),
});

export const rectangleSchema: z.ZodType<RectangleDto> = z.object({
  kind: z.literal('rectangle'),
  ...itemBaseShape,
  children: z.array(z.lazy(() => itemSchema)),
  keepTogether: z.boolean().optional(),
});

export const lineSchema: z.ZodType<LineDto> = z.object({
  kind: z.literal('line'),
  ...itemBaseShape,
});

export const imageSchema: z.ZodType<ImageDto> = z.object({
  kind: z.literal('image'),
  ...itemBaseShape,
  source: z.enum(['External', 'Embedded', 'Database']).optional(),
  value: z.string().optional(),
  mimeType: z.string().optional(),
  sizing: z.string().optional(),
});

export const unknownItemSchema: z.ZodType<UnknownItemDto> = z.object({
  kind: z.literal('unknown'),
  ...itemBaseShape,
  tagName: z.string(),
  path: z.string(),
});

export interface TablixCellDto {
  colSpan?: number;
  rowSpan?: number;
  content: ItemDto | null;
}

export const tablixCellSchema: z.ZodType<TablixCellDto> = z.object({
  colSpan: z.number().int().positive().optional(),
  rowSpan: z.number().int().positive().optional(),
  content: z.lazy(() => itemSchema).nullable(),
});

export const tablixBreakLocationSchema = z.enum(['Start', 'End', 'Between']);
export type TablixBreakLocation = z.infer<typeof tablixBreakLocationSchema>;

export const tablixSortSchema = z.object({
  value: z.string(),
  direction: z.enum(['Ascending', 'Descending']).optional(),
});
export type TablixSortDto = z.infer<typeof tablixSortSchema>;

export interface TablixMemberDto {
  path: number[];
  name?: string;
  expression?: string;
  total: 'none' | 'before' | 'after';
  hidden?: boolean | string;
  sortExpressions?: TablixSortDto[];
  pageBreaks?: TablixBreakLocation[];
  resetPageNumber?: boolean;
  pageName?: string;
  toggleItem?: string;
  repeatOnNewPage?: boolean;
  keepWithGroup?: 'None' | 'Before' | 'After';
  keepTogether?: boolean;
  children: TablixMemberDto[];
}

export const tablixMemberSchema: z.ZodType<TablixMemberDto> = z.lazy(() =>
  z.object({
    path: z.array(z.number().int().nonnegative()),
    name: z.string().optional(),
    expression: z.string().optional(),
    total: z.enum(['none', 'before', 'after']),
    hidden: z.union([z.boolean(), z.string()]).optional(),
    sortExpressions: z.array(tablixSortSchema).optional(),
    pageBreaks: z.array(tablixBreakLocationSchema).optional(),
    resetPageNumber: z.boolean().optional(),
    pageName: z.string().optional(),
    toggleItem: z.string().optional(),
    repeatOnNewPage: z.boolean().optional(),
    keepWithGroup: z.enum(['None', 'Before', 'After']).optional(),
    keepTogether: z.boolean().optional(),
    children: z.array(tablixMemberSchema),
  }),
);

export const tablixHeaderMemberSchema = z.object({
  path: z.array(z.number().int().nonnegative()),
  start: z.number().int().nonnegative(),
  span: z.number().int().positive(),
});
export type TablixHeaderMemberDto = z.infer<typeof tablixHeaderMemberSchema>;

export interface TablixHeaderBandDto {
  size: Length;
  cells: (ItemDto | null)[];
  members?: TablixHeaderMemberDto[];
}

export const tablixHeaderBandSchema: z.ZodType<TablixHeaderBandDto> = z.object({
  size: lengthSchema,
  cells: z.array(z.lazy(() => itemSchema).nullable()),
  members: z.array(tablixHeaderMemberSchema).optional(),
});

export interface TablixHeadersDto {
  offset: { top: Length; left: Length };
  columns: TablixHeaderBandDto[];
  rows: TablixHeaderBandDto[];
  corner: (ItemDto | null)[][];
}

export const tablixHeadersSchema: z.ZodType<TablixHeadersDto> = z.object({
  offset: z.object({ top: lengthSchema, left: lengthSchema }),
  columns: z.array(tablixHeaderBandSchema),
  rows: z.array(tablixHeaderBandSchema),
  corner: z.array(z.array(z.lazy(() => itemSchema).nullable())),
});

export const tablixFilterOperatorSchema = z.enum([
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
]);
export type TablixFilterOperator = z.infer<typeof tablixFilterOperatorSchema>;

export const tablixFilterSchema = z.object({
  expression: z.string(),
  operator: tablixFilterOperatorSchema,
  values: z.array(z.string()),
});
export type TablixFilterDto = z.infer<typeof tablixFilterSchema>;

export interface TablixDto extends ItemBaseDto {
  kind: 'tablix';
  body: {
    columns: Length[];
    rows: { height: Length; cells: TablixCellDto[] }[];
  };
  rowHierarchy: TablixMemberDto[];
  columnHierarchy: TablixMemberDto[];
  headers?: TablixHeadersDto;
  filters?: TablixFilterDto[];
  keepTogether?: boolean;
  repeatColumnHeaders?: boolean;
  repeatRowHeaders?: boolean;
  noRowsMessage?: string;
}

export const tablixSchema: z.ZodType<TablixDto> = z.object({
  kind: z.literal('tablix'),
  ...itemBaseShape,
  body: z.object({
    columns: z.array(lengthSchema),
    rows: z.array(
      z.object({
        height: lengthSchema,
        cells: z.array(tablixCellSchema),
      }),
    ),
  }),
  rowHierarchy: z.array(tablixMemberSchema),
  columnHierarchy: z.array(tablixMemberSchema),
  headers: tablixHeadersSchema.optional(),
  filters: z.array(tablixFilterSchema).optional(),
  keepTogether: z.boolean().optional(),
  repeatColumnHeaders: z.boolean().optional(),
  repeatRowHeaders: z.boolean().optional(),
  noRowsMessage: z.string().optional(),
});

export const itemSchema: z.ZodType<ItemDto> = z.lazy(() =>
  z.union([
    textboxSchema,
    rectangleSchema,
    lineSchema,
    imageSchema,
    tablixSchema,
    unknownItemSchema,
  ]),
);

export interface RegionDto {
  width: Length;
  height: Length;
  items: ItemDto[];
  printOnFirstPage?: boolean;
  printOnLastPage?: boolean;
  present?: boolean;
}

export const regionSchema: z.ZodType<RegionDto> = z.object({
  width: lengthSchema,
  height: lengthSchema,
  items: z.array(itemSchema),
  printOnFirstPage: z.boolean().optional(),
  printOnLastPage: z.boolean().optional(),
  present: z.boolean().optional(),
});

export const pageMarginsSchema = z.object({
  top: lengthSchema,
  bottom: lengthSchema,
  left: lengthSchema,
  right: lengthSchema,
});
export type PageMarginsDto = z.infer<typeof pageMarginsSchema>;

export const pageSchema = z.object({
  width: lengthSchema,
  height: lengthSchema,
  margins: pageMarginsSchema,
  header: regionSchema,
  body: regionSchema,
  footer: regionSchema,
});
export type PageDto = z.infer<typeof pageSchema>;

export const codeFunctionSchema = z.object({
  name: z.string(),
  parameters: z.array(z.string()).optional(),
});
export type CodeFunctionDto = z.infer<typeof codeFunctionSchema>;

export const embeddedImageSchema = z.object({
  name: z.string(),
  mimeType: z.string().optional(),
});
export type EmbeddedImageDto = z.infer<typeof embeddedImageSchema>;

export const reportMetaSchema = z.object({
  code: z.object({
    text: z.string(),
    functions: z.array(codeFunctionSchema),
  }),
  fields: z.array(z.object({ name: z.string(), dataType: z.string().optional() })),
  parameters: z.array(
    z.object({
      name: z.string(),
      dataType: z.string().optional(),
      default: z.string().optional(),
      prompt: z.string().optional(),
    }),
  ),
  embeddedImages: z.array(embeddedImageSchema).optional(),
});
export type ReportMetaDto = z.infer<typeof reportMetaSchema>;

export const projectionSchema = z.object({
  sessionId: z.string(),
  version: z.number().int().nonnegative(),
  reportName: z.string(),
  meta: reportMetaSchema,
  page: pageSchema,
});
export type ProjectionDto = z.infer<typeof projectionSchema>;
