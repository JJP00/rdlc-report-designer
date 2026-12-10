import { z } from 'zod';
import { lengthSchema } from './common.js';
import { paragraphSchema, tablixFilterSchema } from './projection.js';
import { stylePatchSchema } from './style.js';

export const scopeRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('body') }),
  z.object({ kind: z.literal('pageHeader') }),
  z.object({ kind: z.literal('pageFooter') }),
  z.object({ kind: z.literal('rectangle'), id: z.string().min(1) }),
  z.object({
    kind: z.literal('tablixCell'),
    id: z.string().min(1),
    row: z.number().int().nonnegative(),
    col: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('tablixHeader'),
    id: z.string().min(1),
    axis: z.enum(['row', 'column']),
    path: z.array(z.number().int().nonnegative()).min(1),
  }),
  z.object({
    kind: z.literal('tablixCorner'),
    id: z.string().min(1),
    row: z.number().int().nonnegative(),
    col: z.number().int().nonnegative(),
  }),
]);
export type ScopeRef = z.infer<typeof scopeRefSchema>;

const newItemBoxShape = {
  name: z.string().optional(),
  top: lengthSchema,
  left: lengthSchema,
  width: lengthSchema,
  height: lengthSchema,
};

export const newItemSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('textbox'),
    ...newItemBoxShape,
    text: z.string().optional(),
    style: stylePatchSchema.optional(),
  }),
  z.object({
    kind: z.literal('rectangle'),
    ...newItemBoxShape,
    style: stylePatchSchema.optional(),
  }),
  z.object({
    kind: z.literal('line'),
    ...newItemBoxShape,
    style: stylePatchSchema.optional(),
  }),
  z.object({
    kind: z.literal('image'),
    ...newItemBoxShape,
    style: stylePatchSchema.optional(),
  }),
  z.object({
    kind: z.literal('tablix'),
    ...newItemBoxShape,
    style: stylePatchSchema.optional(),
  }),
]);
export type NewItemSpec = z.infer<typeof newItemSpecSchema>;

const setLocation = z.object({
  cmd: z.literal('setLocation'),
  id: z.string().min(1),
  top: lengthSchema,
  left: lengthSchema,
});

const setSize = z.object({
  cmd: z.literal('setSize'),
  id: z.string().min(1),
  width: lengthSchema,
  height: lengthSchema,
});

const setBounds = z.object({
  cmd: z.literal('setBounds'),
  id: z.string().min(1),
  top: lengthSchema,
  left: lengthSchema,
  width: lengthSchema,
  height: lengthSchema,
});

const setZIndex = z.object({
  cmd: z.literal('setZIndex'),
  id: z.string().min(1),
  zIndex: z.number().int(),
});

const setName = z.object({
  cmd: z.literal('setName'),
  id: z.string().min(1),
  name: z.string().min(1),
});

const setVisibility = z.object({
  cmd: z.literal('setVisibility'),
  id: z.string().min(1),
  hidden: z.union([z.boolean(), z.string()]).nullable(),
});

const setMemberVisibility = z.object({
  cmd: z.literal('setMemberVisibility'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  hidden: z.union([z.boolean(), z.string()]).nullable(),
});

const setItemOptions = z.object({
  cmd: z.literal('setItemOptions'),
  id: z.string().min(1),
  canGrow: z.boolean().optional(),
  keepTogether: z.boolean().optional(),
  repeatColumnHeaders: z.boolean().optional(),
  repeatRowHeaders: z.boolean().optional(),
  noRowsMessage: z.string().optional(),
});

const setItemPageBreak = z.object({
  cmd: z.literal('setItemPageBreak'),
  id: z.string().min(1),
  breakLocation: z.enum(['None', 'Start', 'End', 'Between']).nullable(),
});

const setStyle = z.object({
  cmd: z.literal('setStyle'),
  id: z.string().min(1),
  style: stylePatchSchema,
});

const insertItem = z.object({
  cmd: z.literal('insertItem'),
  scope: scopeRefSchema,
  index: z.number().int().nonnegative(),
  item: newItemSpecSchema,
});

const deleteItem = z.object({
  cmd: z.literal('deleteItem'),
  id: z.string().min(1),
});

const moveItem = z.object({
  cmd: z.literal('moveItem'),
  id: z.string().min(1),
  toScope: scopeRefSchema,
  toIndex: z.number().int().nonnegative(),
  top: lengthSchema.optional(),
  left: lengthSchema.optional(),
});

const duplicateItem = z.object({
  cmd: z.literal('duplicateItem'),
  id: z.string().min(1),
  name: z.string().min(1).optional(),
});

const setText = z.object({
  cmd: z.literal('setText'),
  id: z.string().min(1),
  p: z.number().int().nonnegative(),
  r: z.number().int().nonnegative(),
  value: z.string(),
});

const setParagraphs = z.object({
  cmd: z.literal('setParagraphs'),
  id: z.string().min(1),
  paragraphs: z.array(paragraphSchema),
});

const setRunLabel = z.object({
  cmd: z.literal('setRunLabel'),
  id: z.string().min(1),
  p: z.number().int().nonnegative(),
  r: z.number().int().nonnegative(),
  label: z.string().nullable(),
});

const setPageSize = z.object({
  cmd: z.literal('setPageSize'),
  width: lengthSchema,
  height: lengthSchema,
});

const setPageMargins = z.object({
  cmd: z.literal('setPageMargins'),
  top: lengthSchema,
  bottom: lengthSchema,
  left: lengthSchema,
  right: lengthSchema,
});

const setRegionHeight = z.object({
  cmd: z.literal('setRegionHeight'),
  region: z.enum(['pageHeader', 'pageFooter', 'body']),
  height: lengthSchema,
});

const setSectionWidth = z.object({
  cmd: z.literal('setSectionWidth'),
  width: lengthSchema,
});

const setHeaderFooterOptions = z.object({
  cmd: z.literal('setHeaderFooterOptions'),
  region: z.enum(['pageHeader', 'pageFooter']),
  printOnFirstPage: z.boolean().optional(),
  printOnLastPage: z.boolean().optional(),
});

const setRegionPresent = z.object({
  cmd: z.literal('setRegionPresent'),
  region: z.enum(['pageHeader', 'pageFooter']),
  present: z.boolean(),
});

const setReportCode = z.object({
  cmd: z.literal('setReportCode'),
  code: z.string(),
});

const setImageOptions = z.object({
  cmd: z.literal('setImageOptions'),
  id: z.string().min(1),
  source: z.enum(['External', 'Embedded', 'Database']).nullable().optional(),
  value: z.string().nullable().optional(),
  mimeType: z.string().nullable().optional(),
  sizing: z.string().nullable().optional(),
});

const resizeTable = z.object({
  cmd: z.literal('resizeTable'),
  id: z.string().min(1),
  top: lengthSchema,
  left: lengthSchema,
  width: lengthSchema,
  height: lengthSchema,
});

const resizeColumn = z.object({
  cmd: z.literal('resizeColumn'),
  id: z.string().min(1),
  column: z.number().int().nonnegative(),
  width: lengthSchema,
});

const resizeRow = z.object({
  cmd: z.literal('resizeRow'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  height: lengthSchema,
});

const addRow = z.object({
  cmd: z.literal('addRow'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  where: z.enum(['above', 'below']).optional(),
  height: lengthSchema.optional(),
});

const addRowOutsideGroup = z.object({
  cmd: z.literal('addRowOutsideGroup'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  where: z.enum(['above', 'below']),
  height: lengthSchema.optional(),
});

const addRowInsideGroup = z.object({
  cmd: z.literal('addRowInsideGroup'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  where: z.enum(['above', 'below']),
  height: lengthSchema.optional(),
});

const addTotalRow = z.object({
  cmd: z.literal('addTotalRow'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  where: z.enum(['above', 'below']),
  height: lengthSchema.optional(),
});

const deleteRow = z.object({
  cmd: z.literal('deleteRow'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
});

const addColumn = z.object({
  cmd: z.literal('addColumn'),
  id: z.string().min(1),
  column: z.number().int().nonnegative(),
  where: z.enum(['left', 'right']).optional(),
  width: lengthSchema.optional(),
});

const deleteColumn = z.object({
  cmd: z.literal('deleteColumn'),
  id: z.string().min(1),
  column: z.number().int().nonnegative(),
});

const deleteRows = z.object({
  cmd: z.literal('deleteRows'),
  id: z.string().min(1),
  rows: z.array(z.number().int().nonnegative()).min(1),
});

const deleteColumns = z.object({
  cmd: z.literal('deleteColumns'),
  id: z.string().min(1),
  columns: z.array(z.number().int().nonnegative()).min(1),
});

const mergeCells = z.object({
  cmd: z.literal('mergeCells'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  col: z.number().int().nonnegative(),
  rowSpan: z.number().int().positive(),
  colSpan: z.number().int().positive(),
});

const unmergeCells = z.object({
  cmd: z.literal('unmergeCells'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  col: z.number().int().nonnegative(),
});

const setGroupExpression = z.object({
  cmd: z.literal('setGroupExpression'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  expression: z.string(),
});

const addRowGroup = z.object({
  cmd: z.literal('addRowGroup'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  expression: z.string(),
});

const addColumnGroup = z.object({
  cmd: z.literal('addColumnGroup'),
  id: z.string().min(1),
  column: z.number().int().nonnegative(),
  expression: z.string(),
});

const setGroupName = z.object({
  cmd: z.literal('setGroupName'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  name: z.string().min(1),
});

const deleteRowGroup = z.object({
  cmd: z.literal('deleteRowGroup'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
});

const addRowToGroup = z.object({
  cmd: z.literal('addRowToGroup'),
  id: z.string().min(1),
  row: z.number().int().nonnegative(),
  groupPath: z.array(z.number().int().nonnegative()).min(1),
});

const addColumnToGroup = z.object({
  cmd: z.literal('addColumnToGroup'),
  id: z.string().min(1),
  column: z.number().int().nonnegative(),
  groupPath: z.array(z.number().int().nonnegative()).min(1),
});

const setGroupExpressions = z.object({
  cmd: z.literal('setGroupExpressions'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  expressions: z.array(z.string()).min(1),
});

const setGroupPageBreaks = z.object({
  cmd: z.literal('setGroupPageBreaks'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  between: z.boolean(),
  start: z.boolean(),
  end: z.boolean(),
  resetPageNumber: z.boolean().optional(),
});

const setGroupPageName = z.object({
  cmd: z.literal('setGroupPageName'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  pageName: z.string(),
});

const setTablixFilters = z.object({
  cmd: z.literal('setTablixFilters'),
  id: z.string().min(1),
  filters: z.array(tablixFilterSchema),
});

const setGroupSorting = z.object({
  cmd: z.literal('setGroupSorting'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  sorts: z.array(
    z.object({
      expression: z.string(),
      direction: z.enum(['Ascending', 'Descending']).optional(),
    }),
  ),
});

const setMemberToggleItem = z.object({
  cmd: z.literal('setMemberToggleItem'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  item: z.string().nullable(),
});

const setMemberOptions = z.object({
  cmd: z.literal('setMemberOptions'),
  id: z.string().min(1),
  axis: z.enum(['row', 'column']),
  path: z.array(z.number().int().nonnegative()).min(1),
  repeatOnNewPage: z.boolean().optional(),
  keepWithGroup: z.enum(['None', 'Before', 'After']).optional(),
  keepTogether: z.boolean().optional(),
});

const itemIds = z.array(z.string().min(1)).min(1);

const moveItems = z.object({
  cmd: z.literal('moveItems'),
  ids: itemIds,
  dx: lengthSchema,
  dy: lengthSchema,
});

const deleteItems = z.object({
  cmd: z.literal('deleteItems'),
  ids: itemIds,
});

const duplicateItems = z.object({
  cmd: z.literal('duplicateItems'),
  ids: itemIds,
});

const batchableCommandSchema = z.discriminatedUnion('cmd', [
  moveItems,
  deleteItems,
  duplicateItems,
  setLocation,
  setSize,
  setBounds,
  resizeTable,
  setZIndex,
  setName,
  setVisibility,
  setItemOptions,
  setItemPageBreak,
  setStyle,
  setParagraphs,
  deleteItem,
  duplicateItem,
]);
export type BatchableCommand = z.infer<typeof batchableCommandSchema>;

const batch = z.object({
  cmd: z.literal('batch'),
  commands: z.array(batchableCommandSchema).min(1),
});

export const commandSchema = z.discriminatedUnion('cmd', [
  moveItems,
  deleteItems,
  duplicateItems,
  setLocation,
  setSize,
  setBounds,
  resizeTable,
  resizeColumn,
  resizeRow,
  addRow,
  addRowOutsideGroup,
  addRowInsideGroup,
  addTotalRow,
  deleteRow,
  addColumn,
  deleteColumn,
  deleteRows,
  deleteColumns,
  mergeCells,
  unmergeCells,
  setGroupExpression,
  setGroupName,
  addRowGroup,
  addColumnGroup,
  deleteRowGroup,
  addRowToGroup,
  addColumnToGroup,
  setGroupExpressions,
  setGroupPageBreaks,
  setGroupPageName,
  setGroupSorting,
  setTablixFilters,
  setMemberToggleItem,
  setMemberOptions,
  setZIndex,
  setName,
  setVisibility,
  setMemberVisibility,
  setItemOptions,
  setItemPageBreak,
  setStyle,
  insertItem,
  deleteItem,
  moveItem,
  duplicateItem,
  setText,
  setParagraphs,
  setRunLabel,
  setPageSize,
  setPageMargins,
  setRegionHeight,
  setSectionWidth,
  setHeaderFooterOptions,
  setRegionPresent,
  setReportCode,
  setImageOptions,
  batch,
]);

export type RdlcCommand = z.infer<typeof commandSchema>;
export type CommandName = RdlcCommand['cmd'];
