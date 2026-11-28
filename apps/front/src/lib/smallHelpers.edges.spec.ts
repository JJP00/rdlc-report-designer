import type { ParagraphDto, ReportMetaDto } from '@rdlc-designer/contracts';
import { createTranslator } from '@rdlc-designer/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeProjection } from './bench';
import { COALESCE_MS, commit, createHistory, mapCaret, redo, undo } from './draftHistory';
import { apiErrorMessage, hasErrorDetails } from './errors';
import { createSessionOps, visibleBusyLabel } from './fileOps';
import { INITIAL_PANEL_LAYOUT, PANEL_LIMITS, parsePanelLayout } from './panelLayout';
import {
  createProjectionPreview,
  stylePreview,
  tablixTrackPreview,
  itemPreview,
} from './scrubPreview';
import { createTabUiPersister } from './tabUiPersister';
import { runDisplayText } from './text';
import { commonEffectiveFormat, FORMAT_PRESETS, isExpressionFormat } from './textFormat';
import { variableEntries } from './variables';
import { createTabUiState } from './workspace';

const en = createTranslator('en');
const cm = (value: number) => ({ value, unit: 'cm' as const });

describe('historial del borrador: límites', () => {
  const snapshot = (text: string, value = text) => ({
    text,
    paragraphs: [{ runs: [{ value }] }] as ParagraphDto[],
  });

  it('un cambio solo en el texto, o solo en los párrafos, cuenta', () => {
    const history = createHistory(snapshot('a', 'a'));
    expect(commit(history, snapshot('b', 'a'), { now: 0 }).past).toHaveLength(1);
    expect(commit(history, snapshot('a', 'b'), { now: 0 }).past).toHaveLength(1);
    expect(commit(history, snapshot('a', 'a'), { now: 0 })).toBe(history);
  });

  it('los mismos párrafos por referencia no necesitan compararse', () => {
    const present = snapshot('a');
    const stringify = vi.spyOn(JSON, 'stringify');
    commit(createHistory(present), { ...present }, { now: 0 });
    expect(stringify).not.toHaveBeenCalled();
    stringify.mockRestore();
  });

  it('la ráfaga llega justo hasta la pausa máxima, medida desde la última tecla', () => {
    const first = commit(createHistory(snapshot('')), snapshot('a'), { key: 'k', now: 5000 });
    expect(commit(first, snapshot('ab'), { key: 'k', now: 5000 + COALESCE_MS }).past).toHaveLength(
      1,
    );
    expect(commit(first, snapshot('ab'), { key: 'k', now: 5001 + COALESCE_MS }).past).toHaveLength(
      2,
    );
  });

  it('sin pasado no se fusiona aunque coincida la clave', () => {
    const odd = { ...createHistory(snapshot('a')), burstKey: 'k', burstAt: 0 };
    expect(commit(odd, snapshot('b'), { key: 'k', now: 1 }).past).toHaveLength(1);
  });

  it('rehacer conserva el pasado anterior', () => {
    let history = createHistory(snapshot('a'));
    history = commit(history, snapshot('b'), { now: 0 });
    history = commit(history, snapshot('c'), { now: 1 });
    const again = redo(undo(history));
    expect(again.past.map((entry) => entry.text)).toEqual(['a', 'b']);
  });

  it.each([
    ['abc', 'abXc', 2, 3],
    ['abXc', 'abc', 3, 2],
    ['abXc', 'abc', 2, 2],
    ['aaa', 'aaaa', 3, 4],
    ['aaaa', 'aaa', 4, 3],
    ['ab', 'abab', 2, 4],
    ['abab', 'ab', 4, 2],
    ['xaz', 'xbz', 1, 2],
    ['abc', 'xyz', 1, 3],
    ['abc', 'abc', 99, 3],
    ['abc', 'abc', -4, 0],
  ])('de «%s» a «%s», el cursor %i pasa a %i', (before, after, caret, expected) => {
    expect(mapCaret(before, after, caret)).toBe(expected);
  });
});

describe('tamaño de paneles: datos guardados dudosos', () => {
  const stored = (value: unknown) => parsePanelLayout(JSON.stringify(value));

  it('el estado inicial no fija el alto ni pliega nada', () => {
    expect(INITIAL_PANEL_LAYOUT).toMatchObject({
      problemsSized: false,
      inspectorCollapsed: false,
    });
  });

  it.each([null, '', '{', '3', 'null', '"x"'])('«%s» da el estado inicial', (raw) => {
    expect(parsePanelLayout(raw)).toBe(INITIAL_PANEL_LAYOUT);
  });

  it.each(['300', null, true])('un tamaño %o usa el inicial', (value) => {
    expect(stored({ sizes: { hierarchy: value } }).sizes.hierarchy).toBe(
      PANEL_LIMITS.hierarchy.initial,
    );
  });

  it.each([
    [{}, false],
    [{ problemsSized: 'true', inspectorCollapsed: 1 }, false],
    [{ problemsSized: true, inspectorCollapsed: true }, true],
  ])('las marcas de %j quedan en %s', (value, expected) => {
    const layout = stored(value);
    expect([layout.problemsSized, layout.inspectorCollapsed]).toEqual([expected, expected]);
  });
});

describe('vista previa al arrastrar: índices y ausentes', () => {
  const base = makeProjection(1);
  const table = {
    kind: 'tablix' as const,
    id: 'T',
    top: cm(0),
    left: cm(0),
    width: cm(2),
    height: cm(2),
    body: { columns: [cm(1), cm(1)], rows: [{ height: cm(1), cells: [] }] },
    rowHierarchy: [],
    columnHierarchy: [],
  };
  const projection = {
    ...base,
    page: { ...base.page, body: { ...base.page.body, items: [...base.page.body.items, table] } },
  };

  it.each([
    ['column', 0, 1],
    ['column', 1, 1],
    ['column', -1, 0],
    ['column', 2, 0],
    ['row', 0, 1],
    ['row', -1, 0],
    ['row', 1, 0],
  ] as const)('%s %i produce %i parches', (axis, index, count) => {
    expect(tablixTrackPreview('T', axis, index, cm(5))(projection)).toHaveLength(count);
  });

  it.each(['ghost', 'Textbox1'])('sobre «%s» no hay parche de rejilla', (id) => {
    expect(tablixTrackPreview(id, 'row', 0, cm(5))(projection)).toStrictEqual([]);
  });

  it('un estilo sobre un item que no existe no produce parche', () => {
    expect(stylePreview(['ghost'], { color: '#000000' })(projection)).toStrictEqual([]);
  });

  it('un parche sobre un item que no existe se ignora', () => {
    const preview = createProjectionPreview();
    expect(preview.apply(projection, itemPreview('ghost', { zIndex: 1 }))).toBe(projection);
    expect(preview.revert(projection)).toBe(projection);
  });

  it('si el item previsualizado desaparece, el resto se restaura', () => {
    const preview = createProjectionPreview();
    const shown = preview.apply(projection, () => [
      { id: 'Textbox1', patch: { zIndex: 5 } },
      { id: 'T', patch: { zIndex: 6 } },
    ]);
    const without = {
      ...shown,
      page: {
        ...shown.page,
        body: { ...shown.page.body, items: shown.page.body.items.slice(1) },
      },
    };
    expect(preview.revert(without).page.body.items[0]!.zIndex).toBeUndefined();
  });
});

describe('persistencia del ui: temporizador', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const setup = () => {
    vi.useFakeTimers();
    const tabs = new Map([['a', { ui: createTabUiState() }]]);
    const persister = createTabUiPersister({
      tabs: () => tabs,
      delayMs: 100,
      save: vi.fn(),
      remove: vi.fn(),
    });
    return { tabs, persister };
  };

  it('sin pendiente, volcar no anula ningún temporizador', () => {
    const { persister } = setup();
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    persister.flush();
    expect(clear).not.toHaveBeenCalled();
  });

  it('con uno pendiente no programa otro', () => {
    const { persister } = setup();
    persister.schedule();
    persister.schedule();
    expect(vi.getTimerCount()).toBe(1);
  });

  it('cerrar la única pestaña también se vuelca', () => {
    const { tabs, persister } = setup();
    persister.flush();
    tabs.clear();
    persister.schedule();
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe('operaciones de fichero: casos límite', () => {
  it('sin operación no hay pendiente', () => {
    expect(createSessionOps().pending('a')).toBeUndefined();
  });

  it('al terminar la primera, la segunda sigue marcada como en vuelo', async () => {
    const ops = createSessionOps();
    let finish!: (ok: boolean) => void;
    const first = ops.run('a', 'save', () => Promise.resolve(true));
    const second = ops.run(
      'a',
      'saveAs',
      () => new Promise<boolean>((resolve) => (finish = resolve)),
    );
    await first;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(ops.isBusy('a')).toBe(true);
    expect(ops.pending('a')).toBe(second);
    finish(true);
    await second;
  });

  it('la encadenada corre aunque la anterior falle', async () => {
    const ops = createSessionOps();
    const first = ops.run('a', 'save', () => Promise.reject(new Error('io')));
    const second = ops.run('a', 'saveAs', () => Promise.resolve(true));
    await expect(first).rejects.toThrow('io');
    await expect(second).resolves.toBe(true);
  });

  it('sin pestaña activa no toma la etiqueta del workspace como propia', () => {
    expect(
      visibleBusyLabel(
        [
          { id: 1, sessionId: 'b', label: 'B' },
          { id: 2, sessionId: null, label: 'W' },
        ],
        null,
      ),
    ).toBe('W');
  });
});

describe('errores de la API: detalles', () => {
  const message = (data: unknown) => apiErrorMessage({ message: 'm', data }, en, 'f');

  it('sin detalles útiles queda solo el mensaje', () => {
    expect(message(undefined)).toBe('m');
    expect(message([])).toBe('m');
    expect(message([3, null, '  '])).toBe('m');
  });

  it('lista los textos y por eso es multilínea', () => {
    const text = message(['uno', 7, 'dos']);
    expect(text).toBe('m\n• uno\n• dos');
    expect(hasErrorDetails(text)).toBe(true);
    expect(hasErrorDetails('m')).toBe(false);
  });
});

describe('texto de diseño y formatos', () => {
  it.each([
    // Con espacios delante es expresión, pero ya no se resume al nombre.
    ['  =Fields!A.Value', '[exp]'],
    ['a =  ', 'a =  '],
    ['x=Fields!A.Value', 'x=Fields!A.Value'],
    ['=Fields!A.Value + 1', '[exp]'],
    ['=1 & Fields!A.Value', '[exp]'],
    ['=FIRST(Fields!A.Value, "ds")', 'FIRST(A)'],
  ])('«%s» se pinta «%s»', (value, shown) => {
    expect(runDisplayText({ value })).toBe(shown);
  });

  it('una etiqueta vacía no se usa', () => {
    expect(runDisplayText({ value: '=Fields!A.Value', label: '' })).toBe('A');
  });

  it('cada preset tiene un nombre en el catálogo', () => {
    expect(FORMAT_PRESETS.filter((preset) => !en.tUnsafe(preset.labelKey))).toEqual([]);
  });

  it('una expresión puede llevar espacios delante, no detrás del texto', () => {
    expect(isExpressionFormat(' =x')).toBe(true);
    expect(isExpressionFormat('x= ')).toBe(false);
  });

  it('sin runs no hay formato común, aunque el item declare uno', () => {
    expect(commonEffectiveFormat([], { format: 'N2' })).toBeUndefined();
    expect(commonEffectiveFormat([{ runs: [] }], { format: 'N2' })).toBeUndefined();
  });
});

describe('variables del informe', () => {
  const meta: ReportMetaDto = {
    code: { text: '', functions: [{ name: 'F', parameters: ['a', 'b'] }] },
    fields: [],
    parameters: [{ name: 'P', dataType: 'String' }],
  };

  it('lista todos los Globals y User del estándar', () => {
    const names = variableEntries(meta).map((entry) => entry.name);
    expect(names).toEqual([
      'P',
      'F',
      'PageNumber',
      'TotalPages',
      'ExecutionTime',
      'ReportName',
      'PageName',
      'RenderFormat',
      'UserID',
      'Language',
    ]);
  });

  it('parámetros y funciones llevan su detalle', () => {
    expect(variableEntries(meta).map((entry) => entry.detail)).toEqual([
      'String',
      'a, b',
      ...Array<undefined>(8).fill(undefined),
    ]);
  });

  it('con traductor, cada entrada trae la etiqueta de su grupo', () => {
    const [parameter] = variableEntries(meta, en.t);
    expect(parameter).toMatchObject({
      name: 'P',
      groupLabel: en.tUnsafe(parameter!.group),
    });
  });
});
