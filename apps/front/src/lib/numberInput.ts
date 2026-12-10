export function parseNumberDraft(draft: string): number | undefined {
  const trimmed = draft.trim();
  if (trimmed === '') return undefined;

  const lastComma = trimmed.lastIndexOf(',');
  const lastDot = trimmed.lastIndexOf('.');
  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    const decimal = lastComma > lastDot ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    normalized = trimmed.split(thousands).join('').replace(decimal, '.');
  } else {
    normalized = trimmed.replace(',', '.');
  }

  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(normalized)) return undefined;
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) ? value : undefined;
}
