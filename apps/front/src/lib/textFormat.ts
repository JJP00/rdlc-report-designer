import type { ParagraphDto, StyleDto, TextRunDto } from '@rdlc-designer/contracts';
import type { CatalogKey } from '@rdlc-designer/i18n';

export interface FormatPreset {
  id: string;
  labelKey: CatalogKey;
  value: string;
}

export const FORMAT_PRESETS: readonly FormatPreset[] = [
  { id: 'n0', labelKey: 'toolbar.formatField.presets.n0', value: 'N0' },
  { id: 'n2', labelKey: 'toolbar.formatField.presets.n2', value: 'N2' },
  { id: 'p0', labelKey: 'toolbar.formatField.presets.p0', value: 'P0' },
  { id: 'p2', labelKey: 'toolbar.formatField.presets.p2', value: 'P2' },
  { id: 'c2', labelKey: 'toolbar.formatField.presets.c2', value: 'C2' },
  { id: 'date-short', labelKey: 'toolbar.formatField.presets.dateShort', value: 'd' },
  { id: 'date-long', labelKey: 'toolbar.formatField.presets.dateLong', value: 'D' },
  { id: 'date-time', labelKey: 'toolbar.formatField.presets.dateTime', value: 'g' },
];

export const GENERAL_FORMAT: null = null;

export type FormatSelection = string | 'mixed' | undefined;

export function presetValue(id: string): string | undefined {
  return FORMAT_PRESETS.find((preset) => preset.id === id)?.value;
}

export function isExpressionFormat(value: string): boolean {
  return value.trimStart().startsWith('=');
}

export function normalizeFormatInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '=') return null;
  return trimmed;
}

export function formatPresetId(value: FormatSelection): string {
  if (value === undefined) return 'general';
  if (value === 'mixed') return 'mixed';
  const preset = FORMAT_PRESETS.find((candidate) => candidate.value === value);
  if (preset) return preset.id;
  return isExpressionFormat(value) ? 'expression' : 'custom';
}

export function effectiveRunFormat(
  paragraph: ParagraphDto,
  run: TextRunDto,
  itemStyle?: StyleDto,
): string | undefined {
  return run.style?.format ?? paragraph.style?.format ?? itemStyle?.format;
}

export function commonEffectiveFormat(
  paragraphs: ParagraphDto[],
  itemStyle?: StyleDto,
): FormatSelection {
  const formats: (string | undefined)[] = [];
  for (const paragraph of paragraphs) {
    for (const run of paragraph.runs) {
      formats.push(effectiveRunFormat(paragraph, run, itemStyle));
    }
  }
  if (formats.length === 0) return undefined;

  const [first] = formats;
  return formats.every((format) => format === first) ? first : 'mixed';
}
