import { createTranslator } from '@rdlc-designer/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeProjection } from './bench';
import {
  activateTab,
  applyDirtyChanged,
  applyDocumentChanged,
  applyExternalReloadFailed,
  closeTargets,
  createdStatus,
  createTab,
  createTabUiState,
  createWorkspace,
  cycleTab,
  findTabByPath,
  IDLE_STATUS,
  isCaseInsensitivePathPlatform,
  moveTab,
  normalizePath,
  openedStatus,
  openTab,
  patchTabProjection,
  sameTabUi,
  updateTabUi,
  type TabUiState,
  type WorkspaceState,
} from './workspace';

const es = createTranslator('es').t;

const tab = (sessionId: string, dirty = false) =>
  createTab({
    sessionId,
    path: `C:/r/${sessionId}.rdlc`,
    projection: makeProjection(0),
    dirty,
  });

const workspace = (...ids: string[]): WorkspaceState =>
  ids.reduce((state, id) => openTab(state, tab(id)), createWorkspace());

describe('sameTabUi', () => {
  const full = (): TabUiState => ({
    selectedId: 'a',
    selectedIds: ['a', 'b'],
    selectedCell: {
      id: 't',
      row: 1,
      col: 2,
      endRow: 3,
      endCol: 4,
      extra: [
        { row: 5, col: 6 },
        { row: 7, col: 8 },
      ],
    },
    zoom: 1,
    showVariables: true,
    showHierarchy: true,
  });
  const cell = (patch: Partial<NonNullable<TabUiState['selectedCell']>>) => ({
    selectedCell: { ...full().selectedCell!, ...patch },
  });

  it('compara por valor', () => {
    expect(sameTabUi(full(), full())).toBe(true);
  });

  it.each<[string, Partial<TabUiState>]>([
    ['el item', { selectedId: 'b' }],
    ['la lista', { selectedIds: ['a', 'c'] }],
    ['la longitud de la lista', { selectedIds: ['a'] }],
    ['quitar la celda', { selectedCell: null }],
    ['la tabla de la celda', cell({ id: 'u' })],
    ['la fila', cell({ row: 9 })],
    ['la columna', cell({ col: 9 })],
    ['la fila final', cell({ endRow: 9 })],
    ['la columna final', cell({ endCol: 9 })],
    ['menos sueltas', cell({ extra: [{ row: 5, col: 6 }] })],
    [
      'la fila de una suelta',
      cell({
        extra: [
          { row: 5, col: 6 },
          { row: 0, col: 8 },
        ],
      }),
    ],
    [
      'la columna de una suelta',
      cell({
        extra: [
          { row: 5, col: 6 },
          { row: 7, col: 0 },
        ],
      }),
    ],
    ['quitar las sueltas', cell({ extra: undefined })],
    ['el zoom', { zoom: 2 }],
    ['las variables', { showVariables: false }],
    ['la jerarquía', { showHierarchy: false }],
  ])('distingue %s', (_, patch) => {
    expect(sameTabUi(full(), { ...full(), ...patch })).toBe(false);
    expect(sameTabUi({ ...full(), ...patch }, full())).toBe(false);
  });

  it('sin sueltas y con lista vacía de sueltas es lo mismo', () => {
    expect(
      sameTabUi(
        { ...full(), ...cell({ extra: [] }) },
        { ...full(), ...cell({ extra: undefined }) },
      ),
    ).toBe(true);
  });

  it('el mismo objeto es igual sin mirar dentro', () => {
    const odd = { ...full(), zoom: Number.NaN };
    expect(sameTabUi(odd, odd)).toBe(true);
  });

  it('dos sin celda son iguales y una sola no', () => {
    expect(sameTabUi(createTabUiState(), createTabUiState())).toBe(true);
    expect(sameTabUi(createTabUiState(), { ...createTabUiState(), ...cell({}) })).toBe(false);
  });

  it('un parche sin efecto devuelve el mismo estado', () => {
    const state = workspace('a');
    expect(updateTabUi(state, 'a', { zoom: createTabUiState().zoom })).toBe(state);
    expect(updateTabUi(state, 'ghost', { zoom: 2 })).toBe(state);
  });
});

describe('textos por defecto (ES)', () => {
  it('estado inicial, apertura y creación', () => {
    expect(IDLE_STATUS).toBe(es('app.status.idle'));
    expect(openedStatus('a.rdlc')).toBe(es('app.status.opened', { path: 'a.rdlc' }));
    expect(openedStatus('a.rdlc')).toContain('a.rdlc');
    expect(createdStatus('b.rdlc')).toBe(es('app.status.created', { path: 'b.rdlc' }));
    expect(createdStatus('b.rdlc')).not.toBe(openedStatus('b.rdlc'));
  });

  it.each([
    ['unsupportedSchema', 'app.status.reloadUnsupportedSchema'],
    ['unreadable', 'app.status.reloadUnreadable'],
  ] as const)('una recarga fallida por «%s» lo explica', (reason, key) => {
    const next = applyExternalReloadFailed(workspace('a'), {
      sessionId: 'a',
      reason,
    } as never);
    expect(next.tabs.get('a')!.status).toBe(es(key));
  });
});

describe('rutas por plataforma', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<[string, unknown, boolean]>([
    ['sin navigator', undefined, true],
    ['sin userAgent', {}, true],
    ['userAgent vacío', { userAgent: '' }, true],
    ['Node (tests)', { userAgent: 'Node.js/22' }, true],
    ['Windows', { userAgent: 'Mozilla/5.0 (Windows NT 10.0)' }, true],
    ['Linux', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }, false],
    ['macOS', { userAgent: 'Mozilla/5.0 (Macintosh)' }, false],
    ['algo que solo se parece a Node', { userAgent: 'nodexjs' }, false],
  ])('%s', (_, navigator, insensitive) => {
    vi.stubGlobal('navigator', navigator);
    expect(isCaseInsensitivePathPlatform()).toBe(insensitive);
  });

  it.each([
    ['C:\\a\\\\b\\', 'C:/a/b'],
    ['/a//b///', '/a/b'],
    ['/', '/'],
  ])('«%s» se normaliza a «%s»', (path, expected) => {
    expect(normalizePath(path, false)).toBe(expected);
  });

  it('una pestaña huérfana en el orden no rompe la búsqueda', () => {
    const state = { ...workspace('a'), order: ['ghost', 'a'] };
    expect(findTabByPath(state, 'C:/r/a.rdlc')).toBe('a');
  });
});

describe('pestañas: casos límite', () => {
  it('reabrir una sesión actualiza sus datos y la activa', () => {
    const state = workspace('a', 'b');
    const projection = { ...makeProjection(1), version: 5 };
    const next = openTab(state, { ...tab('a'), path: 'C:/r/nuevo.rdlc', projection, dirty: true });

    expect(next.order).toEqual(['a', 'b']);
    expect(next.activeSessionId).toBe('a');
    expect(next.tabs.get('a')).toMatchObject({
      path: 'C:/r/nuevo.rdlc',
      projection,
      dirty: true,
    });
  });

  it('activar la activa o una que no existe no cambia nada', () => {
    const state = workspace('a', 'b');
    expect(activateTab(state, 'b')).toBe(state);
    expect(activateTab(state, 'ghost')).toBe(state);
  });

  it('parchear la proyección toca solo esa pestaña', () => {
    const state = workspace('a', 'b');
    const next = patchTabProjection(state, 'a', (projection) => ({ ...projection, version: 9 }));
    expect(next.tabs.get('a')!.projection.version).toBe(9);
    expect(next.tabs.get('b')).toBe(state.tabs.get('b'));
    const patch = vi.fn();
    expect(patchTabProjection(state, 'ghost', patch)).toBe(state);
    expect(patch).not.toHaveBeenCalled();
  });

  it.each<[string, (state: WorkspaceState) => WorkspaceState]>([
    ['sin activa', (state) => ({ ...state, activeSessionId: null })],
    ['sin orden', (state) => ({ ...state, order: [] })],
    ['activa fuera del orden', (state) => ({ ...state, activeSessionId: 'ghost' })],
  ])('rotar %s no hace nada', (_, broken) => {
    const state = broken(workspace('a', 'b'));
    expect(cycleTab(state, 1)).toBe(state);
  });

  it.each<[Parameters<typeof closeTargets>[1], string, string[]]>([
    ['self', 'a', ['a']],
    ['others', 'a', ['b', 'c']],
    ['right', 'a', ['b', 'c']],
    ['self', 'ghost', []],
    ['others', 'ghost', []],
    ['right', 'ghost', []],
  ])('cerrar «%s» desde %s: %j', (scope, anchor, expected) => {
    expect(closeTargets(workspace('a', 'b', 'c'), scope, anchor)).toEqual(expected);
  });

  it('«guardadas» ignora ids sin pestaña', () => {
    const state = { ...workspace('a'), order: ['ghost', 'a'] };
    expect(closeTargets(state, 'saved', 'a')).toEqual(['a']);
  });

  it('mover más allá del final la deja la última', () => {
    expect(moveTab(workspace('a', 'b', 'c'), 'a', 99).order).toEqual(['b', 'c', 'a']);
    const state = workspace('a', 'b', 'c');
    expect(moveTab(state, 'c', 99)).toBe(state);
  });

  it('una proyección con la misma versión sustituye a la anterior', () => {
    const state = workspace('a');
    const projection = { ...makeProjection(2), version: 1 };
    const next = applyDocumentChanged(state, {
      sessionId: 'a',
      reason: 'command',
      projection,
    } as never);
    expect(next.tabs.get('a')!.projection).toBe(projection);
  });

  it('quedar limpia no borra el mensaje de guardado', () => {
    const saved = es('app.status.savedPrefix');
    const base = workspace('a');
    const state = { ...base, tabs: new Map([['a', { ...tab('a'), status: saved }]]) };
    const next = applyDirtyChanged(state, { sessionId: 'a', dirty: false });
    expect(next.tabs.get('a')!.status).toBe(saved);
  });
});
