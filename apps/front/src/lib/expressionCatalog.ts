import type { ReportMetaDto } from '@rdlc-designer/contracts';
import { type Translator } from '@rdlc-designer/i18n';
import { VARIABLE_GROUPS, variableEntries } from './variables';

export const RDL_BUILTINS = [
  'IIf',
  'Choose',
  'Switch',
  'InScope',
  'IsNothing',
  'IsNumeric',
  'IsDate',
  'Sum',
  'Avg',
  'Min',
  'Max',
  'Count',
  'CountDistinct',
  'CountRows',
  'First',
  'Last',
  'Previous',
  'RunningValue',
  'RowNumber',
  'StDev',
  'Var',
  'Lookup',
  'LookupSet',
  'MultiLookup',
  'Join',
  'Format',
  'FormatCurrency',
  'FormatDateTime',
  'FormatNumber',
  'FormatPercent',
  'Len',
  'Left',
  'Right',
  'Mid',
  'Replace',
  'Trim',
  'LTrim',
  'RTrim',
  'LCase',
  'UCase',
  'InStr',
  'Split',
  'StrDup',
  'StrReverse',
  'Asc',
  'Chr',
  'Space',
  'Str',
  'Val',
  'CStr',
  'CInt',
  'CDbl',
  'CDec',
  'CLng',
  'CBool',
  'CDate',
  'DateAdd',
  'DateDiff',
  'DatePart',
  'DateSerial',
  'DateValue',
  'Day',
  'Month',
  'Year',
  'Hour',
  'Minute',
  'Second',
  'Now',
  'Today',
  'TimeOfDay',
  'Abs',
  'Ceiling',
  'Floor',
  'Round',
  'Int',
  'Fix',
  'Exp',
  'Log',
  'Sqrt',
  'Sgn',
  'Rnd',
  'Array',
  'IsArray',
  'UBound',
  'LBound',
  'Filter',
  'Nothing',
];

export const VB_KEYWORDS = [
  'AddHandler',
  'And',
  'As',
  'Boolean',
  'ByRef',
  'ByVal',
  'Case',
  'Catch',
  'Class',
  'Const',
  'Date',
  'Decimal',
  'Delegate',
  'Dim',
  'Do',
  'Double',
  'Each',
  'Else',
  'ElseIf',
  'End',
  'Enum',
  'Event',
  'Exit',
  'False',
  'Finally',
  'For',
  'Friend',
  'Function',
  'Get',
  'Handles',
  'If',
  'Implements',
  'In',
  'Inherits',
  'Integer',
  'Is',
  'Long',
  'Loop',
  'Me',
  'Mod',
  'Module',
  'New',
  'Next',
  'Not',
  'Nothing',
  'Object',
  'Or',
  'Overloads',
  'Overrides',
  'Private',
  'Property',
  'Protected',
  'Public',
  'RaiseEvent',
  'ReadOnly',
  'ReDim',
  'Return',
  'Select',
  'Set',
  'Shared',
  'Single',
  'Static',
  'Step',
  'String',
  'Structure',
  'Sub',
  'Then',
  'Throw',
  'To',
  'True',
  'Try',
  'TypeOf',
  'Until',
  'Variant',
  'Wend',
  'While',
  'With',
  'Xor',
];

export type CompletionKind =
  'field' | 'parameter' | 'function' | 'global' | 'user' | 'code' | 'builtin';

export interface CompletionEntry {
  label: string;
  insertText: string;
  kind: CompletionKind;
  detail?: string;
}

export interface CompletionSuggestion {
  label: string;
  labelDetail?: string;
  insertText: string;
  kind: CompletionKind;
  detail?: string;
  snippet: boolean;
  sortText: string;
}

const GROUP_KINDS: Record<string, CompletionKind> = {
  [VARIABLE_GROUPS.fields]: 'field',
  [VARIABLE_GROUPS.parameters]: 'parameter',
  [VARIABLE_GROUPS.functions]: 'code',
  [VARIABLE_GROUPS.globals]: 'global',
  [VARIABLE_GROUPS.user]: 'user',
};

const GROUP_ORDER: CompletionKind[] = ['field', 'parameter', 'code', 'global', 'user', 'builtin'];

export function expressionCompletions(meta: ReportMetaDto, t: Translator['t']): CompletionEntry[] {
  const variables: CompletionEntry[] = variableEntries(meta).map((entry) => ({
    label: entry.name,
    insertText: entry.expression.replace(/^=/, ''),
    kind: GROUP_KINDS[entry.group] ?? 'function',
    ...(entry.detail ? { detail: entry.detail } : {}),
  }));

  const builtins: CompletionEntry[] = RDL_BUILTINS.map((name) => ({
    label: name,
    insertText: `${name}(`,
    kind: 'builtin',
    detail: t('lib.expression.builtinDetail'),
  }));

  return [...variables, ...builtins];
}

export function completionSuggestions(
  meta: ReportMetaDto,
  t: Translator['t'],
): CompletionSuggestion[] {
  return expressionCompletions(meta, t).map((entry) => {
    const isCallable = entry.kind === 'builtin' || entry.kind === 'code';
    const order = GROUP_ORDER.indexOf(entry.kind);

    return {
      label: entry.label,
      ...(entry.kind === 'code' && entry.detail ? { labelDetail: `(${entry.detail})` } : {}),
      insertText: isCallable ? `${entry.insertText}$0)` : entry.insertText,
      kind: entry.kind,
      ...(entry.detail ? { detail: entry.detail } : {}),
      snippet: isCallable,
      sortText: `${order < 0 ? GROUP_ORDER.length : order}-${entry.label.toLowerCase()}`,
    };
  });
}
