import type { ParagraphDto, StyleDto, StylePatch, TextRunDto } from '@rdlc-designer/contracts';

/**
 * Helpers del editor de texto del Textbox (párrafos → runs). Todas las
 * operaciones son **inmutables** y devuelven la lista nueva; las que no tienen
 * efecto (p. ej. borrar el último run de un párrafo) devuelven la misma lista,
 * porque el XSD exige al menos un párrafo con un TextRun.
 */

/** Un textbox es "simple" cuando se edita inline: un párrafo con un run. */
export function isSimpleText(paragraphs: ParagraphDto[]): boolean {
  return paragraphs.length <= 1 && (paragraphs[0]?.runs.length ?? 0) <= 1;
}

export function isExpressionRun(run: TextRunDto): boolean {
  return run.value.trimStart().startsWith('=');
}

/** Run nuevo, heredando el formato del vecino para que nazca con su aspecto. */
export function newRun(kind: 'text' | 'expression', neighbor?: TextRunDto): TextRunDto {
  const run: TextRunDto = { value: kind === 'expression' ? '=' : '' };
  if (neighbor?.style) run.style = { ...neighbor.style };
  return run;
}

/* ------------------------------ runs ------------------------------------ */

export function updateRun(
  paragraphs: ParagraphDto[],
  p: number,
  r: number,
  patch: Partial<TextRunDto>,
): ParagraphDto[] {
  return paragraphs.map((paragraph, index) =>
    index !== p
      ? paragraph
      : {
          ...paragraph,
          runs: paragraph.runs.map((run, runIndex) =>
            runIndex !== r ? run : { ...run, ...patch },
          ),
        },
  );
}

/** Estilo por run, fusionado con el que ya tuviera (`''`/null = heredar). */
export function setRunStyle(
  paragraphs: ParagraphDto[],
  p: number,
  r: number,
  patch: StylePatch,
): ParagraphDto[] {
  const run = paragraphs[p]?.runs[r];
  if (!run) return paragraphs;
  return updateRun(paragraphs, p, r, { style: mergeStyle(run.style, patch) });
}

export function setParagraphStyle(
  paragraphs: ParagraphDto[],
  p: number,
  patch: StylePatch,
): ParagraphDto[] {
  return paragraphs.map((paragraph, index) =>
    index !== p ? paragraph : { ...paragraph, style: mergeStyle(paragraph.style, patch) },
  );
}

/**
 * Fusiona un parche en el estilo del nivel. Un valor `null` o cadena vacía
 * **quita** la propiedad (heredar del nivel superior): es lo que hace la opción
 * "(heredada)" de los controles de fuente.
 */
function mergeStyle(style: StyleDto | undefined, patch: StylePatch): StyleDto | undefined {
  const next: Record<string, unknown> = { ...style };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === '') delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  return Object.keys(next).length > 0 ? (next as StyleDto) : undefined;
}

export function addRun(
  paragraphs: ParagraphDto[],
  p: number,
  kind: 'text' | 'expression',
): ParagraphDto[] {
  const paragraph = paragraphs[p];
  if (!paragraph) return paragraphs;
  const last = paragraph.runs[paragraph.runs.length - 1];
  return paragraphs.map((item, index) =>
    index !== p ? item : { ...item, runs: [...item.runs, newRun(kind, last)] },
  );
}

export function duplicateRun(paragraphs: ParagraphDto[], p: number, r: number): ParagraphDto[] {
  const run = paragraphs[p]?.runs[r];
  if (!run) return paragraphs;
  return paragraphs.map((paragraph, index) =>
    index !== p
      ? paragraph
      : {
          ...paragraph,
          runs: [
            ...paragraph.runs.slice(0, r + 1),
            { ...run, style: run.style ? { ...run.style } : undefined },
            ...paragraph.runs.slice(r + 1),
          ],
        },
  );
}

export function removeRun(paragraphs: ParagraphDto[], p: number, r: number): ParagraphDto[] {
  const runs = paragraphs[p]?.runs ?? [];
  if (runs.length <= 1) return paragraphs;
  return paragraphs.map((paragraph, index) =>
    index !== p ? paragraph : { ...paragraph, runs: runs.filter((_, runIndex) => runIndex !== r) },
  );
}

/** Mueve el run una posición (`delta` ±1) dentro de su párrafo. */
export function moveRun(
  paragraphs: ParagraphDto[],
  p: number,
  r: number,
  delta: number,
): ParagraphDto[] {
  const runs = paragraphs[p]?.runs ?? [];
  const to = r + delta;
  if (to < 0 || to >= runs.length) return paragraphs;
  return paragraphs.map((paragraph, index) => {
    if (index !== p) return paragraph;
    const next = [...runs];
    const [moved] = next.splice(r, 1);
    next.splice(to, 0, moved!);
    return { ...paragraph, runs: next };
  });
}

/** Alterna texto ↔ expresión (`=…`). El valor se conserva (con o sin `=`). */
export function toggleRunKind(paragraphs: ParagraphDto[], p: number, r: number): ParagraphDto[] {
  const run = paragraphs[p]?.runs[r];
  if (!run) return paragraphs;
  const expression = isExpressionRun(run);
  const value = expression ? run.value.trimStart().slice(1) : `=${run.value}`;
  return updateRun(paragraphs, p, r, { value });
}

/* ---------------------------- párrafos ---------------------------------- */

export function addParagraph(paragraphs: ParagraphDto[]): ParagraphDto[] {
  const last = paragraphs[paragraphs.length - 1];
  return [...paragraphs, { runs: [newRun('text', last?.runs[last.runs.length - 1])] }];
}

export function duplicateParagraph(paragraphs: ParagraphDto[], p: number): ParagraphDto[] {
  const paragraph = paragraphs[p];
  if (!paragraph) return paragraphs;
  const clone: ParagraphDto = {
    runs: paragraph.runs.map((run) => ({
      ...run,
      style: run.style ? { ...run.style } : undefined,
    })),
    style: paragraph.style ? { ...paragraph.style } : undefined,
  };
  return [...paragraphs.slice(0, p + 1), clone, ...paragraphs.slice(p + 1)];
}

export function removeParagraph(paragraphs: ParagraphDto[], p: number): ParagraphDto[] {
  if (paragraphs.length <= 1) return paragraphs;
  return paragraphs.filter((_, index) => index !== p);
}

export function moveParagraph(
  paragraphs: ParagraphDto[],
  p: number,
  delta: number,
): ParagraphDto[] {
  const to = p + delta;
  if (to < 0 || to >= paragraphs.length) return paragraphs;
  const next = [...paragraphs];
  const [moved] = next.splice(p, 1);
  next.splice(to, 0, moved!);
  return next;
}

/* ------------------------ documento ↔ texto ----------------------------- */

/**
 * Marcadores en el textarea: `⟨BTCMyCompanyName⟩` (la etiqueta de BC del run) o
 * `⟨=Code.GetData(13, 1)⟩` si no tiene. Los ángulos son improbables en el texto
 * de un informe (los corchetes sí se usan en las etiquetas de BC).
 */
export const EXPRESSION_OPEN = '⟨';
export const EXPRESSION_CLOSE = '⟩';

/**
 * Texto del textarea: un párrafo por línea; las expresiones entre marcadores y
 * con su **etiqueta** cuando la tienen (lo que muestra BC/RB).
 */
export function paragraphsToText(paragraphs: ParagraphDto[]): string {
  return paragraphs.map((paragraph) => paragraph.runs.map(runToText).join('')).join('\n');
}

function runToText(run: TextRunDto): string {
  if (!isExpressionRun(run)) return run.value;
  const inside = run.label !== undefined && run.label !== '' ? run.label : run.value;
  return `${EXPRESSION_OPEN}${inside}${EXPRESSION_CLOSE}`;
}

export interface TextToParagraphsOptions {
  /** Cursor tras el cambio: sitúa el cambio cuando el texto repetido lo hace ambiguo. */
  caret?: number;
  /** Párrafos del textbox al abrirlo: resuelven un marcador cortado y vuelto a pegar. */
  known?: ParagraphDto[];
}

/**
 * Párrafos a partir del texto del textarea. Lo que no ha cambiado sigue siendo
 * **su** run, esté en la línea en que esté: se sigue de qué run anterior sale
 * cada carácter (el textarea cambia un único tramo cada vez). Lo escrito se une
 * al run que sustituye o al de su izquierda. Un marcador nuevo o movido se busca
 * por su **etiqueta** (`⟨BTCMyCompanyName⟩`) o su expresión
 * (`⟨=Code.GetData(13, 1)⟩`); con `=` nace como expresión y sin coincidencia,
 * como texto. Cada línea conserva el estilo de su párrafo (`paragraphSources`).
 */
export function textToParagraphs(
  text: string,
  previous: ParagraphDto[],
  options: TextToParagraphsOptions = {},
): ParagraphDto[] {
  const before = paragraphsToText(previous);
  const { prefix, suffix } = editBounds(before, text, options.caret);
  const beforeRuns = runByCharacter(previous);
  const typedEnd = text.length - suffix;
  const isTyped = (at: number): boolean => at >= prefix && at < typedEnd;
  const originAt = (at: number): TextRunDto | undefined => {
    if (isTyped(at)) return undefined;
    return beforeRuns[at < prefix ? at : at - text.length + before.length];
  };
  const firstReplaced = prefix < before.length - suffix ? beforeRuns[prefix] : undefined;
  const replaced = firstReplaced && !isExpressionRun(firstReplaced) ? firstReplaced : undefined;
  const knownRuns = [...previous, ...(options.known ?? [])].flatMap((paragraph) => paragraph.runs);

  const lines = text.split('\n');
  const sources = paragraphSources(before.split('\n'), lines);
  let lineStart = 0;

  return lines.map((line, index) => {
    const source = previous[sources[index] ?? -1];
    const emptyRun = source?.runs.find((run) => run.value === '');
    const runs: TextRunDto[] = [];

    const neighborStyle = (): { style?: TextRunDto['style'] } => {
      const neighbor = runs[runs.length - 1] ?? emptyRun;
      return neighbor?.style ? { style: { ...neighbor.style } } : {};
    };

    const addMarker = (segment: string, at: number): void => {
      const inside = segment.slice(EXPRESSION_OPEN.length, -EXPRESSION_CLOSE.length);
      const origin = originAt(at);
      const match =
        origin && isExpressionRun(origin) && runToText(origin) === segment
          ? origin
          : knownRuns.find(
              (run) => run.label === inside || (isExpressionRun(run) && run.value === inside),
            );
      runs.push(match ? copyRun(match) : { value: inside, ...neighborStyle() });
    };

    const addText = (segment: string, at: number): void => {
      // Un texto reescrito entero que su párrafo ya tenía (movido): es ese run.
      const moved =
        isTyped(at) && isTyped(at + segment.length - 1)
          ? source?.runs.find((run) => !isExpressionRun(run) && run.value === segment)
          : undefined;
      if (moved) {
        runs.push(copyRun(moved));
        return;
      }
      const owners = Array.from({ length: segment.length }, (_, offset) => {
        if (isTyped(at + offset)) return replaced;
        const origin = originAt(at + offset);
        return origin && !isExpressionRun(origin) ? origin : undefined;
      });
      for (let i = 1; i < owners.length; i += 1) owners[i] ??= owners[i - 1];
      for (let i = owners.length - 2; i >= 0; i -= 1) owners[i] ??= owners[i + 1];

      let from = 0;
      for (let to = 1; to <= segment.length; to += 1) {
        if (to < segment.length && owners[to] === owners[from]) continue;
        const owner = owners[from];
        const value = segment.slice(from, to);
        runs.push(owner ? { ...copyRun(owner), value } : { value, ...neighborStyle() });
        from = to;
      }
    };

    let offset = lineStart;
    for (const segment of splitMarkers(line)) {
      if (segment.marker) addMarker(segment.text, offset);
      else if (!isBlankPair(segment.text)) addText(segment.text, offset);
      offset += segment.text.length;
    }
    if (runs.length === 0) runs.push(emptyRun ? copyRun(emptyRun) : { value: '' });
    lineStart += line.length + 1;

    return source?.style ? { runs, style: { ...source.style } } : { runs };
  });
}

function copyRun(run: TextRunDto): TextRunDto {
  return { ...run, ...(run.style ? { style: { ...run.style } } : {}) };
}

/** Run al que pertenece cada carácter de `paragraphsToText` (`undefined` = salto de línea). */
function runByCharacter(paragraphs: ParagraphDto[]): (TextRunDto | undefined)[] {
  return paragraphs.flatMap((paragraph, index) => [
    ...(index > 0 ? [undefined] : []),
    ...paragraph.runs.flatMap((run) =>
      Array.from({ length: runToText(run).length }, (): TextRunDto | undefined => run),
    ),
  ]);
}

/**
 * Cuánto del principio y del final no cambia entre `prev` y `next`. El cambio
 * termina en el caret: lo que hay detrás es el sufijo común. Si no cuadra
 * (p. ej. arrastrar y soltar), el sufijo común más largo.
 */
function editBounds(
  prev: string,
  next: string,
  caretAfter?: number,
): { prefix: number; suffix: number } {
  let suffix = caretAfter === undefined ? -1 : next.length - caretAfter;
  if (
    suffix < 0 ||
    suffix > prev.length ||
    prev.slice(prev.length - suffix) !== next.slice(next.length - suffix)
  ) {
    suffix = 0;
    while (
      suffix < prev.length &&
      suffix < next.length &&
      prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]
    )
      suffix += 1;
  }
  let prefix = 0;
  const maxPrefix = Math.min(prev.length, next.length) - suffix;
  while (prefix < maxPrefix && prev[prefix] === next[prefix]) prefix += 1;
  return { prefix, suffix };
}

/**
 * De qué párrafo anterior sale cada línea nueva (para su estilo). Las líneas
 * intactas del principio y del final siguen siendo su párrafo aunque se inserten
 * o quiten líneas en medio. En el tramo cambiado se va en orden y las líneas que
 * sobran (un párrafo partido o nuevo) siguen al último de ese tramo o, si no
 * había ninguno, al anterior.
 */
function paragraphSources(before: string[], after: string[]): number[] {
  const shortest = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shortest && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < shortest - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix++;
  }
  const lastChanged = before.length - suffix - 1;
  return after.map((_, index) => {
    if (index < prefix) return index;
    if (index >= after.length - suffix) return index - after.length + before.length;
    return Math.max(0, Math.min(index, lastChanged));
  });
}

/** Tramo de una línea del textarea: texto suelto o un marcador `⟨…⟩` completo. */
export interface MarkerSegment {
  text: string;
  /** `true` si el tramo es un marcador que `textToParagraphs` convierte en run. */
  marker: boolean;
}

/** `⟨ ⟩` sin contenido: no es un run. */
function isBlankPair(segment: string): boolean {
  return (
    segment.length >= 2 &&
    segment.startsWith(EXPRESSION_OPEN) &&
    segment.endsWith(EXPRESSION_CLOSE) &&
    segment.slice(EXPRESSION_OPEN.length, -EXPRESSION_CLOSE.length).trim() === ''
  );
}

/**
 * Parte una línea del textarea en texto y marcadores, con el **mismo** criterio
 * que `textToParagraphs` (un `⟨` sin cierre es texto; `⟨ ⟩` vacío no es run).
 * La concatenación de los tramos es la línea tal cual: sirve para resaltar los
 * marcadores detrás del textarea sin mover un carácter.
 */
export function splitMarkers(line: string): MarkerSegment[] {
  const segments: MarkerSegment[] = [];
  let cursor = 0;
  while (cursor < line.length) {
    const open = line.indexOf(EXPRESSION_OPEN, cursor);
    if (open === -1) break;
    const close = line.indexOf(EXPRESSION_CLOSE, open + 1);
    if (close === -1) break;
    const end = close + EXPRESSION_CLOSE.length;
    const inside = line.slice(open + EXPRESSION_OPEN.length, close);
    if (open > cursor) segments.push({ text: line.slice(cursor, open), marker: false });
    segments.push({ text: line.slice(open, end), marker: inside.trim() !== '' });
    cursor = end;
  }
  if (cursor < line.length) segments.push({ text: line.slice(cursor), marker: false });
  return segments;
}

/**
 * Dónde insertar un marcador nuevo con el caret en `caret`: si cae **dentro** de
 * un par `⟨…⟩`, justo detrás de su cierre (partirlo rompería ese run).
 */
export function insertionPointAt(text: string, caret: number): number {
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const lineEnd = text.indexOf('\n', caret);
  const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
  let offset = lineStart;
  for (const segment of splitMarkers(line)) {
    const end = offset + segment.text.length;
    const pair =
      segment.text.length >= 2 &&
      segment.text.startsWith(EXPRESSION_OPEN) &&
      segment.text.endsWith(EXPRESSION_CLOSE);
    if (pair && caret > offset && caret < end) return end;
    offset = end;
  }
  return caret;
}

/* ------------------- expresiones atómicas en el textarea ------------------- */

/** Tramo `[start, end)` del texto (absoluto) que ocupa un marcador. */
export interface MarkerSpan {
  start: number;
  end: number;
}

/** Marcadores que serán runs (`splitMarkers`), en posiciones absolutas del texto. */
export function markerSpans(text: string): MarkerSpan[] {
  const spans: MarkerSpan[] = [];
  let lineStart = 0;
  for (const line of text.split('\n')) {
    let offset = lineStart;
    for (const segment of splitMarkers(line)) {
      if (segment.marker) spans.push({ start: offset, end: offset + segment.text.length });
      offset += segment.text.length;
    }
    lineStart += line.length + 1;
  }
  return spans;
}

/** Marcador que contiene el caret **por dentro** (en un borde no cuenta), o `null`. */
export function markerSpanAt(text: string, caret: number): MarkerSpan | null {
  return markerSpans(text).find((span) => caret > span.start && caret < span.end) ?? null;
}

/**
 * Run de expresión del marcador que contiene el caret por dentro: párrafo, run
 * y tramo del marcador; `null` si el caret no está en uno. Si la línea es
 * exactamente la de `paragraphsToText`, se cuenta por los runs del párrafo (dos
 * runs de texto seguidos son una sola tira en el textarea); si no (el textarea
 * acaba de cambiar), como los parte `textToParagraphs`.
 */
export function markerRunAt(
  text: string,
  caret: number,
  paragraphs: ParagraphDto[],
): { paragraph: number; run: number; span: MarkerSpan } | null {
  const span = markerSpanAt(text, caret);
  if (!span) return null;
  const paragraph = paragraphIndexAt(text, caret);
  const runs = paragraphs[paragraph]?.runs ?? [];
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const lineEnd = text.indexOf('\n', caret);
  const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
  const column = span.start - lineStart;

  const isRun = (run: number): boolean => runs[run] !== undefined && isExpressionRun(runs[run]!);

  if (paragraphsToText([{ runs }]) === line) {
    let offset = 0;
    for (const [index, run] of runs.entries()) {
      if (offset === column && isExpressionRun(run)) return { paragraph, run: index, span };
      offset += paragraphsToText([{ runs: [run] }]).length;
    }
  }

  let run = 0;
  let offset = 0;
  for (const segment of splitMarkers(line)) {
    if (offset === column) return isRun(run) ? { paragraph, run, span } : null;
    // Un `⟨ ⟩` vacío no es run (`textToParagraphs` lo salta).
    if (segment.marker || !isBlankPair(segment.text)) run += 1;
    offset += segment.text.length;
  }
  return null;
}

/**
 * Las expresiones no se editan en el textarea: aplica `prev → next` (lo que el
 * navegador ya escribió, con el caret en `caretAfter`) de forma que ningún
 * marcador quede a medias. Borrar o reemplazar un trozo de un marcador lo
 * quita **entero**; escribir o pegar dentro va detrás de él. Devuelve el texto
 * y el caret; `changed` = hubo que corregir lo del navegador.
 */
export function protectMarkers(
  prev: string,
  next: string,
  caretAfter: number,
): { text: string; caret: number; changed: boolean } {
  const unchanged = { text: next, caret: caretAfter, changed: false };
  if (prev === next) return unchanged;

  const { prefix, suffix } = editBounds(prev, next, caretAfter);

  const inserted = next.slice(prefix, next.length - suffix);
  let from = prefix;
  let to = prev.length - suffix;
  for (const span of markerSpans(prev)) {
    if (from === to) {
      if (from > span.start && from < span.end) from = to = span.end;
      continue;
    }
    const overlaps = from < span.end && to > span.start;
    const covers = from <= span.start && to >= span.end;
    if (overlaps && !covers) {
      from = Math.min(from, span.start);
      to = Math.max(to, span.end);
    }
  }
  if (from === prefix && to === prev.length - suffix) return unchanged;
  return {
    text: prev.slice(0, from) + inserted + prev.slice(to),
    caret: from + inserted.length,
    changed: true,
  };
}

/** Índice de la línea (párrafo) del caret en el textarea. */
export function paragraphIndexAt(text: string, caret: number): number {
  const position = Math.max(0, Math.min(caret, text.length));
  return text.slice(0, position).split('\n').length - 1;
}
