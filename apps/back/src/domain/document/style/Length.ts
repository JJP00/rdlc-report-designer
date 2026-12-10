import type { Length as LengthDto, LengthUnit } from '@rdlc-designer/contracts';

const LENGTH_RE = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(cm|mm|in|pt|pc)?$/;

const CM_PER_UNIT: Record<LengthUnit, number> = {
  cm: 1,
  mm: 0.1,
  in: 2.54,
  pt: 2.54 / 72,
};

export type Length = LengthDto;

export function parseLength(raw: string | undefined): Length | undefined {
  if (raw === undefined) return undefined;
  const match = LENGTH_RE.exec(raw.trim());
  if (!match) return undefined;
  const picas = match[2] === 'pc';
  const value = Number(match[1]) * (picas ? 12 : 1);
  if (!Number.isFinite(value)) return undefined;
  return { value, unit: picas ? 'pt' : ((match[2] as LengthUnit | undefined) ?? 'cm') };
}

export function formatLength(length: Length): string {
  return `${trimNumber(length.value)}${length.unit}`;
}

export function toCm(length: Length): number {
  return length.value * CM_PER_UNIT[length.unit];
}

export function fromCm(value: number, unit: LengthUnit = 'cm'): Length {
  return { value: Number((value / CM_PER_UNIT[unit]).toFixed(6)), unit };
}

export function lengthsEqual(a: Length, b: Length): boolean {
  return Math.abs(toCm(a) - toCm(b)) < 1e-9;
}

function trimNumber(value: number): string {
  return Number(value.toFixed(6)).toString();
}
