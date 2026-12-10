import type { TextRunDto } from '@rdlc-designer/contracts';

export function runDisplayText(run: Pick<TextRunDto, 'value' | 'label'>): string {
  if (!run.value.trimStart().startsWith('=')) return run.value;
  if (run.label !== undefined && run.label !== '') return `[${run.label}]`;

  const reference = SIMPLE_REFERENCE.exec(run.value);
  if (reference) return reference[1]!;

  const aggregate = SIMPLE_AGGREGATE.exec(run.value);
  if (aggregate) return `${aggregate[1]}(${aggregate[2]})`;

  return '[exp]';
}

const SIMPLE_REFERENCE = /^=\s*(?:Fields|Parameters)!([A-Za-z_][A-Za-z0-9_]*)\s*(?:\.Value\s*)?$/;

const AGGREGATE = 'CountDistinct|StDevP|StDev|VarP|Var|First|Last|Sum|Avg|Min|Max|Count';

const SIMPLE_AGGREGATE = new RegExp(
  `^=\\s*(${AGGREGATE})\\s*\\(\\s*Fields!([A-Za-z_][A-Za-z0-9_]*)\\s*(?:\\.Value\\s*)?` +
    '(?:,\\s*(?:"(?:[^"]|"")*"|[-+]?\\d+(?:\\.\\d+)?|True|False)\\s*){0,2}\\)\\s*$',
  'i',
);
