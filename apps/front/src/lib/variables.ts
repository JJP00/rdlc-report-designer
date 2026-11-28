import type { ReportMetaDto } from '@rdlc-designer/contracts';
import type { CatalogKey, Translator } from '@rdlc-designer/i18n';

export interface VariableEntry {
  group: string;
  groupLabel?: string;
  name: string;
  expression: string;
  detail?: string;
}

export const VARIABLE_GROUPS = {
  fields: 'report.variables.groupFields',
  parameters: 'report.variables.groupParameters',
  functions: 'report.variables.groupFunctions',
  globals: 'report.variables.groupGlobals',
  user: 'report.variables.groupUser',
} as const satisfies Record<string, CatalogKey>;

export type VariableGroup = (typeof VARIABLE_GROUPS)[keyof typeof VARIABLE_GROUPS];

interface VariableDraft {
  group: VariableGroup;
  name: string;
  expression: string;
  detail?: string;
}

export const GLOBALS = [
  'PageNumber',
  'TotalPages',
  'ExecutionTime',
  'ReportName',
  'PageName',
  'RenderFormat',
];

export const USER_FIELDS = ['UserID', 'Language'];

export function variableEntries(meta: ReportMetaDto, t?: Translator['t']): VariableEntry[] {
  const fields: VariableDraft[] = meta.fields.map((field) => ({
    group: VARIABLE_GROUPS.fields,
    name: field.name,
    expression: `=Fields!${field.name}.Value`,
    ...(field.dataType ? { detail: field.dataType } : {}),
  }));

  const parameters: VariableDraft[] = meta.parameters.map((parameter) => ({
    group: VARIABLE_GROUPS.parameters,
    name: parameter.name,
    expression: `=Parameters!${parameter.name}.Value`,
    ...(parameter.dataType ? { detail: parameter.dataType } : {}),
  }));

  const functions: VariableDraft[] = meta.code.functions.map((fn) => ({
    group: VARIABLE_GROUPS.functions,
    name: fn.name,
    expression: `=Code.${fn.name}(`,
    ...(fn.parameters?.length ? { detail: fn.parameters.join(', ') } : {}),
  }));

  const globals: VariableDraft[] = GLOBALS.map((name) => ({
    group: VARIABLE_GROUPS.globals,
    name,
    expression: `=Globals!${name}.Value`,
  }));

  const user: VariableDraft[] = USER_FIELDS.map((name) => ({
    group: VARIABLE_GROUPS.user,
    name,
    expression: `=User!${name}`,
  }));

  const drafts: VariableDraft[] = [...fields, ...parameters, ...functions, ...globals, ...user];
  return t ? drafts.map((draft) => ({ ...draft, groupLabel: t(draft.group) })) : drafts;
}
