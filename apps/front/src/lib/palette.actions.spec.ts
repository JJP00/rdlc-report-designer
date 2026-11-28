import type { ItemDto } from '@rdlc-designer/contracts';
import { createTranslatorFor } from '@rdlc-designer/i18n';
import { describe, expect, it, vi } from 'vitest';
import { makeProjection } from './bench';
import {
  PALETTE_ACTION_MARK,
  PALETTE_ACTIONS,
  PALETTE_CATEGORY_KEYS,
  itemKindLabel,
  paletteDisabledActions,
  paletteElements,
  paletteFilter,
  paletteRunner,
  type PaletteActionHandlers,
  type PaletteActionId,
  type PaletteCapabilities,
} from './palette';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = (id: string) => ({ id, top: cm(0), left: cm(0), width: cm(1), height: cm(1) });

describe('tabla de acciones', () => {
  // Datos puros: la instantánea hace visible en revisión cualquier cambio de
  // id, nombre, categoría, atajo o contexto.
  it('declara cada acción con su nombre, categoría, atajo y contexto', () => {
    expect(PALETTE_ACTIONS).toMatchSnapshot();
    expect(PALETTE_CATEGORY_KEYS).toMatchSnapshot();
  });

  it.each(['en', 'es'])('todas sus claves existen en el catálogo «%s»', (locale) => {
    const { tUnsafe } = createTranslatorFor(locale);
    const keys = [
      ...PALETTE_ACTIONS.flatMap((action) =>
        action.shortcutKey ? [action.labelKey, action.shortcutKey] : [action.labelKey],
      ),
      ...Object.values(PALETTE_CATEGORY_KEYS),
    ];
    expect(keys.filter((key) => !tUnsafe(key))).toEqual([]);
  });

  it('no repite ids', () => {
    const ids = PALETTE_ACTIONS.map((action) => action.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('paletteRunner', () => {
  it.each<[PaletteActionId, keyof PaletteActionHandlers, ...unknown[]]>([
    ['new', 'newReport'],
    ['open', 'open'],
    ['save', 'save'],
    ['save-as', 'saveAs'],
    ['close', 'close'],
    ['undo', 'undo'],
    ['redo', 'redo'],
    ['toggle-variables', 'toggleVariables'],
    ['toggle-hierarchy', 'toggleHierarchy'],
    ['toggle-inspector', 'toggleInspector'],
    ['toggle-problems', 'toggleProblems'],
    ['reset-panels', 'resetPanels'],
    ['toggle-theme', 'toggleTheme'],
    ['tab:next', 'nextTab'],
    ['tab:prev', 'prevTab'],
    ['tab:move-left', 'moveTabLeft'],
    ['tab:move-right', 'moveTabRight'],
    ['tab:close-others', 'closeTabs', 'others'],
    ['tab:close-right', 'closeTabs', 'right'],
    ['tab:close-saved', 'closeTabs', 'saved'],
    ['tab:close-all', 'closeTabs', 'all'],
    ['report-properties', 'reportProperties'],
    ['zoom:fit-width', 'zoomFitWidth'],
    ['zoom:100', 'zoom100'],
    ['zoom:in', 'zoomStep', 1],
    ['zoom:out', 'zoomStep', -1],
    ['copy', 'copy'],
    ['cut', 'cut'],
    ['paste', 'paste'],
    ['duplicate', 'duplicate'],
    ['delete', 'delete'],
    ['bring-to-front', 'zOrder', 'front'],
    ['send-to-back', 'zOrder', 'back'],
    ['select-parent', 'selectParent'],
    ['format:bold', 'toggleFormat', 'bold'],
    ['format:italic', 'toggleFormat', 'italic'],
    ['format:underline', 'toggleFormat', 'underline'],
    ['align:left', 'setTextAlign', 'Left'],
    ['align:center', 'setTextAlign', 'Center'],
    ['align:right', 'setTextAlign', 'Right'],
    ['valign:top', 'setVerticalAlign', 'Top'],
    ['valign:middle', 'setVerticalAlign', 'Middle'],
    ['valign:bottom', 'setVerticalAlign', 'Bottom'],
    ['list:bulleted', 'setListStyle', 'Bulleted'],
    ['list:numbered', 'setListStyle', 'Numbered'],
    ['list:none', 'setListStyle', 'None'],
    ['check-updates', 'checkUpdates'],
    ['edit-text', 'editText'],
    ['tablix-filters', 'tablixFilters'],
    ['insert:textbox', 'insertTextbox'],
    ['insert:rectangle', 'insertRectangle'],
    ['insert:line', 'insertLine'],
    ['insert:image', 'insertImage'],
    ['insert:tablix', 'insertTablix'],
  ])('«%s» llama a %s', (action, handler, ...args) => {
    const calls: [string, unknown[]][] = [];
    const handlers = new Proxy({} as PaletteActionHandlers, {
      get:
        (_, name: string) =>
        (...received: unknown[]) =>
          calls.push([name, received]),
    });
    // El Proxy crea la función al leerla: el mapa del runner las lee todas.
    paletteRunner(handlers)(action);
    expect(calls).toEqual([[handler, args]]);
  });

  it('no ejecuta nada hasta que se pide', () => {
    const closeTabs = vi.fn();
    paletteRunner({ closeTabs } as unknown as PaletteActionHandlers);
    expect(closeTabs).not.toHaveBeenCalled();
  });
});

describe('paletteDisabledActions por contexto', () => {
  const nothing: PaletteCapabilities = {
    hasDocument: false,
    hasSelection: false,
    hasTextbox: false,
    hasTablix: false,
    hasClipboard: false,
    tabCount: 0,
    activeTabIndex: -1,
    hasSavedTab: false,
    canCheckUpdates: false,
  };
  const enabled = (capabilities: Partial<PaletteCapabilities>) => {
    const disabled = paletteDisabledActions({ ...nothing, ...capabilities });
    return new Set(
      PALETTE_ACTIONS.filter((action) => !disabled.has(action.id)).map((action) => action.id),
    );
  };
  const needing = (...needs: string[]) =>
    new Set(
      PALETTE_ACTIONS.filter((action) => needs.includes(action.needs ?? 'none')).map(
        (action) => action.id,
      ),
    );

  it.each<[string, Partial<PaletteCapabilities>, string[]]>([
    ['sin nada', {}, []],
    ['documento', { hasDocument: true }, ['document']],
    [
      'selección con documento',
      { hasDocument: true, hasSelection: true },
      ['document', 'selection'],
    ],
    ['selección sin documento', { hasSelection: true }, []],
    ['textbox', { hasTextbox: true }, ['textbox']],
    ['tablix', { hasTablix: true }, ['tablix']],
    [
      'portapapeles con documento',
      { hasDocument: true, hasClipboard: true },
      ['document', 'clipboard'],
    ],
    ['portapapeles sin documento', { hasClipboard: true }, []],
    ['una sola pestaña', { tabCount: 1, activeTabIndex: 0 }, []],
    [
      'dos pestañas, activa la primera',
      { tabCount: 2, activeTabIndex: 0 },
      ['otherTabs', 'tabsRight'],
    ],
    ['dos pestañas, activa la última', { tabCount: 2, activeTabIndex: 1 }, ['otherTabs']],
    ['sin pestaña activa', { tabCount: 2, activeTabIndex: -1 }, ['otherTabs']],
    ['alguna guardada', { hasSavedTab: true }, ['savedTabs']],
    ['actualizaciones', { canCheckUpdates: true }, ['updates']],
  ])('%s', (_, capabilities, needs) => {
    expect(enabled(capabilities)).toEqual(needing('none', ...needs));
  });
});

describe('paletteElements: texto buscable', () => {
  const haystack = (item: ItemDto) => {
    const base = makeProjection(0);
    const projection = {
      ...base,
      page: { ...base.page, body: { ...base.page.body, items: [item] } },
    };
    return paletteElements(projection)[0];
  };

  it('une el texto de todos los runs y sus etiquetas', () => {
    expect(
      haystack({
        ...box('T1'),
        kind: 'textbox',
        paragraphs: [
          { runs: [{ value: 'a' }, { value: '=x', label: 'L' }] },
          { runs: [{ value: 'b' }] },
        ],
      }),
    ).toEqual({ id: 'T1', kind: 'textbox', haystack: 'T1 · Textbox · a =x [L] b' });
  });

  it.each<[ItemDto, string]>([
    [{ ...box('I'), kind: 'image', value: 'logo' } as unknown as ItemDto, 'I · Imagen · logo'],
    [{ ...box('I'), kind: 'image' } as unknown as ItemDto, 'I · Imagen'],
    [{ ...box('R'), kind: 'rectangle', children: [] }, 'R · Rectángulo'],
  ])('%o → «%s»', (item, expected) => {
    expect(haystack(item)!.haystack).toBe(expected);
  });

  it.each([
    ['textbox', 'Textbox'],
    ['rectangle', 'Rectángulo'],
    ['line', 'Línea'],
    ['image', 'Imagen'],
    ['tablix', 'Tablix'],
    ['unknown', 'Desconocido'],
  ] as const)('el tipo %s se llama «%s»', (kind, label) => {
    expect(itemKindLabel(kind)).toBe(label);
  });
});

describe('paletteFilter: puntuación', () => {
  it.each<[string, string, string[], number]>([
    // valor, búsqueda, palabras clave, puntos
    ['guardar', '', [], 1],
    ['guardar', '   ', [], 1],
    ['guardar', 'guar', [], 1],
    ['guardar', 'dar', [], 0.6],
    ['guardar como', 'como', [], 1],
    ['tab-como', 'como', [], 1],
    ['tab2como', 'como', [], 0.6],
    ['x', 'como', ['como'], 0.7],
    ['x', 'omo', ['como'], 0.3],
    ['x', 'como', ['a', 'como'], 0.7],
    ['x', 'bc', ['ab', 'cd'], 0],
    ['x', 'ab cd', ['ab', 'cd'], 0.7],
    ['xcomo', 'como', ['como'], 0.6],
    ['guardar como', '  guar   como ', [], 1],
    ['guardar como', 'guar omo', [], 0.8],
    ['guardar', 'guar zzz', [], 0],
    ['Línea', 'linea', [], 1],
    ['linea', 'LÍNEA', [], 1],
    [`${PALETTE_ACTION_MARK}guardar`, 'guar', [], 2],
    [`${PALETTE_ACTION_MARK}guardar`, 'dar', [], 1.6],
    [`${PALETTE_ACTION_MARK}guardar`, 'zzz', [], 0],
    [`${PALETTE_ACTION_MARK}guardar`, PALETTE_ACTION_MARK, [], 0],
  ])('«%s» con «%s» %j → %d', (value, search, keywords, score) => {
    expect(paletteFilter(value, search, keywords)).toBeCloseTo(score);
  });

  it('las palabras clave son opcionales', () => {
    expect(paletteFilter('abc', 'Stryker')).toBe(0);
  });
});
