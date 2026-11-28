// @vitest-environment jsdom
import { createTranslator } from '@rdlc-designer/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Host de Monaco contra un Monaco falso: qué se registra, cómo se crea cada
 * editor y cómo se sincroniza el valor sin pisar lo que se está escribiendo.
 */

const monaco = vi.hoisted(() => ({
  languages: {
    register: vi.fn(),
    setMonarchTokensProvider: vi.fn(),
    setLanguageConfiguration: vi.fn(),
    registerCompletionItemProvider: vi.fn(),
    CompletionItemKind: {
      Field: 'Field',
      Variable: 'Variable',
      Function: 'Function',
      Value: 'Value',
      Constant: 'Constant',
      Method: 'Method',
    },
    CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
  },
  editor: { defineTheme: vi.fn(), setTheme: vi.fn(), create: vi.fn() },
  KeyMod: { CtrlCmd: 2048 },
  KeyCode: { Enter: 3, Escape: 9 },
  Range: class {
    constructor(...edges: number[]) {
      Object.assign(this, { edges });
    }
  },
}));

vi.mock('monaco-editor/editor/editor.api', () => monaco);
vi.mock('monaco-editor/editor/editor.worker.js?worker', () => ({
  default: class FakeWorker {},
}));
vi.mock('monaco-editor/editor/browser/coreCommands.js', () => ({}));
vi.mock('monaco-editor/editor/common/standaloneStrings.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/clipboard/browser/clipboard.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/dnd/browser/dnd.js', () => ({}));
vi.mock('monaco-editor/features/find/register.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/folding/browser/folding.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/indentation/browser/indentation.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/multicursor/browser/multicursor.js', () => ({}));
vi.mock(
  'monaco-editor/editor/contrib/placeholderText/browser/placeholderText.contribution.js',
  () => ({}),
);
vi.mock('monaco-editor/editor/contrib/snippet/browser/snippetController2.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/suggest/browser/suggestController.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js', () => ({}));
vi.mock('monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js', () => ({}));

const t = createTranslator('en').t;

interface Action {
  id: string;
  label: string;
  keybindings: number[];
  precondition?: string;
  run: () => void;
}

/** Editor falso: guarda el valor, el foco, la posición y lo registrado. */
function fakeEditor(initial: string) {
  const state = { value: initial, focused: false, caret: 0, position: undefined as unknown };
  const actions = new Map<string, Action>();
  const listeners = {
    change: [] as ((event: { isFlush: boolean }) => void)[],
    blur: [] as (() => void)[],
    focus: [] as (() => void)[],
  };
  const dirty = { set: vi.fn() };
  const disposables = { change: vi.fn(), blur: vi.fn() };
  const emitChange = (isFlush: boolean) => {
    for (const listener of listeners.change) listener({ isFlush });
  };
  const model = {
    getOffsetAt: () => state.caret,
    getPositionAt: (offset: number) => ({ offset }),
    getFullModelRange: () => ({ whole: true, getEndPosition: () => ({ end: true }) }),
  };
  const editor = {
    getValue: () => state.value,
    setValue: vi.fn((value: string) => {
      state.value = value;
      emitChange(true);
    }),
    hasTextFocus: () => state.focused,
    getModel: vi.fn((): typeof model | null => model),
    getSelection: vi.fn((): { getEndPosition: () => object } | null => ({
      getEndPosition: () => ({}),
    })),
    setSelection: vi.fn(),
    setPosition: vi.fn(),
    focus: vi.fn(),
    executeEdits: vi.fn(),
    updateOptions: vi.fn(),
    dispose: vi.fn(),
    addAction: (action: Action) => actions.set(action.id, action),
    createContextKey: vi.fn(() => dirty),
    onDidChangeModelContent: (listener: (event: { isFlush: boolean }) => void) => {
      listeners.change.push(listener);
      return { dispose: disposables.change };
    },
    onDidBlurEditorText: (listener: () => void) => {
      listeners.blur.push(listener);
      return { dispose: disposables.blur };
    },
    onDidFocusEditorText: (listener: () => void) => listeners.focus.push(listener),
  };
  /** El usuario teclea. */
  const type = (value: string) => {
    state.value = value;
    emitChange(false);
  };
  return { editor, state, actions, listeners, dirty, disposables, type };
}

type Host = typeof import('./monacoSetup');

let host: Host;
let editors: ReturnType<typeof fakeEditor>[];

beforeEach(async () => {
  // El lenguaje se registra una vez por módulo: cada test parte de cero.
  vi.resetModules();
  vi.clearAllMocks();
  document.body.innerHTML = '';
  document.documentElement.className = '';
  editors = [];
  monaco.editor.create.mockImplementation((_, options: { value: string }) => {
    const fake = fakeEditor(options.value);
    editors.push(fake);
    return fake.editor;
  });
  host = await import('./monacoSetup');
});

/** Observadores creados en el test: cada recarga del módulo crea el suyo. */
const observers: MutationObserver[] = [];
const NativeObserver = MutationObserver;

beforeEach(() => {
  vi.stubGlobal(
    'MutationObserver',
    class extends NativeObserver {
      constructor(callback: MutationCallback) {
        super(callback);
        observers.push(this);
      }
    },
  );
});

afterEach(() => {
  for (const observer of observers.splice(0)) observer.disconnect();
  vi.unstubAllGlobals();
});

function create(
  options: Partial<import('./monacoSetup').ExpressionEditorOptions> = {},
  extra: { onSubmit?: () => void; onChange?: () => void; onCancel?: () => void } = {},
) {
  const callbacks = { onCommit: vi.fn(), onFocus: vi.fn(), ...extra };
  const handles = host.createExpressionEditor(
    document.createElement('div'),
    { value: 'abc', mode: 'expression', ariaLabel: 'Value', t, ...options },
    callbacks,
  );
  const fake = editors.at(-1)!;
  const created = monaco.editor.create.mock.lastCall![1] as Record<string, unknown>;
  return { handles, callbacks, fake, created };
}

describe('entorno', () => {
  it('Monaco usa el worker empaquetado', () => {
    expect(window.MonacoEnvironment!.getWorker!('', '')).toBeTruthy();
  });
});

describe('registro del lenguaje', () => {
  it('registra lenguajes, reglas, parejas y temas una sola vez', () => {
    create();
    create();

    expect(monaco.languages.register.mock.calls).toMatchSnapshot('languages');
    expect(monaco.languages.setMonarchTokensProvider.mock.calls).toMatchSnapshot('tokens');
    expect(monaco.languages.setLanguageConfiguration.mock.calls).toMatchSnapshot('pairs');
    expect(monaco.editor.defineTheme.mock.calls).toMatchSnapshot('themes');
    expect(monaco.languages.register).toHaveBeenCalledTimes(2);
    expect(monaco.editor.defineTheme).toHaveBeenCalledTimes(2);
    expect(monaco.languages.registerCompletionItemProvider.mock.calls.map(([id]) => id)).toEqual([
      host.RDLC_LANGUAGE_ID,
      host.RDLC_CODE_LANGUAGE_ID,
    ]);
  });

  describe('reglas del resaltado', () => {
    type Rule = [RegExp, unknown];
    const rules = () => {
      create();
      const [, language] = monaco.languages.setMonarchTokensProvider.mock.calls[1]!;
      return (language as { tokenizer: { root: Rule[] } }).tokenizer.root;
    };
    /** Primera regla que casa al principio del texto, como Monarch. */
    const token = (text: string) => {
      for (const [pattern, name] of rules()) {
        const match = new RegExp(`^(?:${pattern.source})`).exec(text);
        if (match) return [match[0], typeof name === 'string' ? name : 'word'];
      }
      return undefined;
    };

    it.each([
      ["' nota (1)", "' nota (1)", 'comment'],
      ['"a ""b"" c" & x', '"a ""b"" c"', 'string'],
      ['Fields!Name', 'Fields!', 'namespace'],
      ['Parameters!P', 'Parameters!', 'namespace'],
      ['Globals!G', 'Globals!', 'namespace'],
      ['User!U', 'User!', 'namespace'],
      ['ReportItems!R', 'ReportItems!', 'namespace'],
      ['Code.Fn', 'Code', 'namespace'],
      ['Code !x', 'Code', 'namespace'],
      ['Codes', 'Codes', 'word'],
      ['_a9 b', '_a9', 'word'],
      ['12.50)', '12.50', 'number'],
      ['3e+10 ', '3e+10', 'number'],
      ['7E2', '7E2', 'number'],
      ['<= 1', '<=', 'operator'],
      ['>1', '>', 'operator'],
      ['& x', '&', 'operator'],
      ['\\2', '\\', 'operator'],
      ['(', '(', 'delimiter'],
      [',', ',', 'delimiter'],
    ])('«%s» empieza por «%s» (%s)', (text, match, name) => {
      expect(token(text)).toEqual([match, name]);
    });

    it('un valor es texto hasta que empieza por `=`', () => {
      create();
      const [, language] = monaco.languages.setMonarchTokensProvider.mock.calls[0]!;
      const { root, text } = (language as { tokenizer: Record<string, [RegExp, unknown][]> })
        .tokenizer;
      expect(root!.map(([pattern]) => pattern.source)).toEqual(['\\s+', '=', '.']);
      expect(text!.map(([pattern]) => pattern.source)).toEqual(['.+']);
    });
  });
});

describe('autocompletado', () => {
  const meta = {
    code: { text: '', functions: [{ name: 'Fn', parameters: ['v'] }] },
    fields: [{ name: 'Amount', dataType: 'Decimal' }],
    parameters: [{ name: 'Company' }],
  };

  async function suggest(value: string, language: 'value' | 'code' = 'value') {
    create();
    const provider = monaco.languages.registerCompletionItemProvider.mock.calls[0]![1] as {
      triggerCharacters: string[];
      provideCompletionItems: (
        model: object,
        position: object,
      ) => { suggestions: Record<string, unknown>[] };
    };
    const model = {
      getLanguageId: () =>
        language === 'code' ? host.RDLC_CODE_LANGUAGE_ID : host.RDLC_LANGUAGE_ID,
      getValue: () => value,
      getWordUntilPosition: () => ({ startColumn: 2, endColumn: 5 }),
    };
    const { suggestions } = provider.provideCompletionItems(model, { lineNumber: 7 });
    return { provider, suggestions };
  }

  const useMeta = async () => (await import('./completionMeta')).setCompletionMeta(meta);
  const labelled = (suggestions: Record<string, unknown>[], label: string) =>
    suggestions.find((entry) => {
      const own = entry.label as string | { label: string };
      return (typeof own === 'string' ? own : own.label) === label;
    })!;

  it('se dispara con `!` y `.`', async () => {
    await useMeta();
    const { provider } = await suggest('=');
    expect(provider.triggerCharacters).toEqual(['!', '.']);
  });

  it('un texto sin `=` no sugiere', async () => {
    await useMeta();
    expect((await suggest('Total =')).suggestions).toEqual([]);
  });

  it.each<[string, 'value' | 'code']>([
    ['  =Fi', 'value'],
    ['Dim x', 'code'],
  ])('sugiere en «%s» (%s)', async (value, language) => {
    await useMeta();
    expect((await suggest(value, language)).suggestions.length).toBeGreaterThan(0);
  });

  it('sin informe no sugiere', async () => {
    expect((await suggest('=')).suggestions).toEqual([]);
  });

  it('reemplaza la palabra bajo el cursor', async () => {
    await useMeta();
    const amount = labelled((await suggest('=Am')).suggestions, 'Amount');
    expect(amount).toEqual({
      label: 'Amount',
      kind: 'Field',
      insertText: 'Fields!Amount.Value',
      insertTextRules: undefined,
      detail: 'Decimal',
      sortText: '0-amount',
      range: { edges: [7, 2, 7, 5] },
    });
  });

  it('una función lleva su firma y se inserta como fragmento', async () => {
    await useMeta();
    const fn = labelled((await suggest('=')).suggestions, 'Fn');
    expect(fn.label).toEqual({ label: 'Fn', detail: ' (v)' });
    expect(fn.insertTextRules).toBe(4);
  });

  it.each([
    ['Amount', 'Field'],
    ['Company', 'Variable'],
    ['Fn', 'Function'],
    ['UserID', 'Value'],
    ['PageNumber', 'Constant'],
    ['IIf', 'Method'],
  ])('%s usa el icono %s', async (label, kind) => {
    await useMeta();
    expect(labelled((await suggest('=')).suggestions, label).kind).toBe(kind);
  });
});

describe('creación del editor', () => {
  it.each(['expression', 'code'] as const)('opciones en modo %s', (mode) => {
    const { created } = create({ mode, placeholder: 'ph' });
    const { overflowWidgetsDomNode, ...options } = created;
    expect(options).toMatchSnapshot();
    expect(overflowWidgetsDomNode).toBeInstanceOf(HTMLDivElement);
  });

  it('comparte un único host de widgets con el estilo de Monaco en el body', () => {
    const first = create().created.overflowWidgetsDomNode as HTMLElement;
    const second = create().created.overflowWidgetsDomNode;
    expect(second).toBe(first);
    expect(first.parentElement).toBe(document.body);
    expect(first.className).toBe('monaco-editor');
    expect(first.hasAttribute('data-rdlc-overflow-widgets')).toBe(true);
    expect(first.getAttribute('style')).toMatchSnapshot();
  });

  it('toma el tema de la página y lo sigue en caliente', async () => {
    document.documentElement.classList.add('dark');
    expect(create().created.theme).toBe('rdlc-dark');
    create();

    document.documentElement.classList.remove('dark');
    await vi.waitFor(() => expect(monaco.editor.setTheme).toHaveBeenCalledWith('rdlc-light'));
    // Un único observador aunque haya varios editores.
    expect(monaco.editor.setTheme).toHaveBeenCalledOnce();
    expect(create().created.theme).toBe('rdlc-light');
  });

  it('solo observa la clase', async () => {
    create();
    document.documentElement.setAttribute('lang', 'es');
    await Promise.resolve();
    expect(monaco.editor.setTheme).not.toHaveBeenCalled();
  });
});

describe('atajos', () => {
  const describeActions = (actions: Map<string, Action>) =>
    [...actions.values()].map(({ run: _, ...rest }) => rest);

  it('una expresión aplica con Intro y Ctrl+Intro', () => {
    const { fake } = create();
    expect(describeActions(fake.actions)).toEqual([
      { id: 'rdlc-submit', label: t('lib.monaco.apply'), keybindings: [2051] },
      {
        id: 'rdlc-submit-enter',
        label: t('lib.monaco.applyEnter'),
        keybindings: [3],
        precondition: '!suggestWidgetVisible',
      },
    ]);
  });

  it('en código, Intro es una línea nueva', () => {
    const { fake } = create({ mode: 'code' });
    expect([...fake.actions.keys()]).toEqual(['rdlc-submit']);
  });

  it.each(['rdlc-submit', 'rdlc-submit-enter'])('%s confirma', (id) => {
    const { fake, callbacks } = create();
    fake.actions.get(id)!.run();
    expect(callbacks.onCommit).toHaveBeenCalledOnce();
  });

  it.each(['rdlc-submit', 'rdlc-submit-enter'])('%s prefiere `onSubmit`', (id) => {
    const onSubmit = vi.fn();
    const { fake, callbacks } = create({}, { onSubmit });
    fake.actions.get(id)!.run();
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(callbacks.onCommit).not.toHaveBeenCalled();
  });

  it('Escape descarta lo tecleado, solo si hay algo', () => {
    const onCancel = vi.fn();
    const { fake } = create({}, { onCancel });
    const discard = fake.actions.get('rdlc-discard')!;
    expect(discard).toMatchObject({
      label: t('lib.monaco.discard'),
      keybindings: [9],
      precondition: '!suggestWidgetVisible && rdlcDirty',
    });
    fake.type('abcd');
    discard.run();
    expect(fake.state.value).toBe('abc');
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('marca «sucio» respecto al último valor externo', () => {
    const { fake, handles } = create();
    expect(fake.editor.createContextKey).toHaveBeenCalledWith('rdlcDirty', false);
    fake.type('abcd');
    expect(fake.dirty.set).toHaveBeenLastCalledWith(true);
    fake.type('abc');
    expect(fake.dirty.set).toHaveBeenLastCalledWith(false);
    handles.updateValue('xyz');
    fake.type('xyz');
    expect(fake.dirty.set).toHaveBeenLastCalledWith(false);
  });

  it('`onChange` solo avisa de teclas, no de valores externos', () => {
    const onChange = vi.fn();
    const { fake, handles } = create({}, { onChange });
    handles.updateValue('nuevo');
    expect(onChange).not.toHaveBeenCalled();
    fake.type('nuevos');
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('sin `onChange` teclear no falla', () => {
    const { fake } = create();
    expect(() => fake.type('z')).not.toThrow();
  });

  it('perder el foco confirma y ganarlo avisa', () => {
    const { fake, callbacks } = create();
    for (const listener of fake.listeners.blur) listener();
    for (const listener of fake.listeners.focus) listener();
    expect(callbacks.onCommit).toHaveBeenCalledOnce();
    expect(callbacks.onFocus).toHaveBeenCalledOnce();
  });
});

describe('manejadores', () => {
  it('lee el valor, el foco y la etiqueta', () => {
    const { handles, fake } = create();
    expect(handles.getValue()).toBe('abc');
    expect(handles.hasTextFocus()).toBe(false);
    fake.state.focused = true;
    expect(handles.hasTextFocus()).toBe(true);
    handles.setAriaLabel('Expression');
    expect(fake.editor.updateOptions).toHaveBeenCalledWith({ ariaLabel: 'Expression' });
  });

  it('el mismo valor no reescribe', () => {
    const { handles, fake } = create();
    handles.updateValue('abc');
    expect(fake.editor.setValue).not.toHaveBeenCalled();
  });

  it('sin foco el valor externo manda y no mueve el cursor', () => {
    const { handles, fake } = create();
    fake.type('tecleado');
    handles.updateValue('externo');
    expect(fake.state.value).toBe('externo');
    expect(fake.editor.setPosition).not.toHaveBeenCalled();
  });

  it('con foco no pisa lo tecleado', () => {
    const { handles, fake } = create();
    fake.state.focused = true;
    fake.type('tecleado');
    handles.updateValue('externo');
    expect(fake.state.value).toBe('tecleado');
  });

  it('con foco y sin teclear recoloca el cursor junto al cambio', () => {
    const { handles, fake } = create();
    fake.state.focused = true;
    fake.state.caret = 3;
    handles.updateValue('abcdef');
    expect(fake.state.value).toBe('abcdef');
    expect(fake.editor.setPosition).toHaveBeenCalledExactlyOnceWith({ offset: 6 });
  });

  it.each(['getModel', 'getSelection'] as const)('sin `%s` no recoloca', (method) => {
    const { handles, fake } = create();
    fake.state.focused = true;
    fake.editor[method].mockReturnValue(null);
    handles.updateValue('abcdef');
    expect(fake.state.value).toBe('abcdef');
    expect(fake.editor.setPosition).not.toHaveBeenCalled();
  });

  it.each<['all' | 'end' | undefined, number, number]>([
    ['all', 1, 0],
    ['end', 0, 1],
    [undefined, 0, 0],
  ])('dar el foco con «%s» coloca el cursor', (caret, selections, positions) => {
    const { handles, fake } = create();
    handles.focus(caret);
    expect(fake.editor.focus).toHaveBeenCalledOnce();
    expect(fake.editor.setSelection).toHaveBeenCalledTimes(selections);
    expect(fake.editor.setPosition).toHaveBeenCalledTimes(positions);
    if (selections) {
      expect(fake.editor.setSelection.mock.lastCall![0]).toMatchObject({ whole: true });
    }
    if (positions) expect(fake.editor.setPosition).toHaveBeenCalledWith({ end: true });
  });

  it('sin modelo solo da el foco', () => {
    const { handles, fake } = create();
    fake.editor.getModel.mockReturnValue(null);
    handles.focus('all');
    expect(fake.editor.setSelection).not.toHaveBeenCalled();
  });

  it.each<[string, string, string]>([
    ['', '=Fields!A.Value', '=Fields!A.Value'],
    ['   ', '=Fields!A.Value', '=Fields!A.Value'],
    ['=1 & ', '=Fields!A.Value', 'Fields!A.Value'],
    ['=1', 'a=b', 'a=b'],
  ])('insertar en «%s» pega la expresión como toca', (value, expression, text) => {
    const { handles, fake } = create({ value });
    const selection = { getEndPosition: () => ({}) };
    fake.editor.getSelection.mockReturnValue(selection);
    handles.insertAtCursor(expression);
    expect(fake.editor.executeEdits).toHaveBeenCalledExactlyOnceWith('rdlc-insert', [
      { range: selection, text, forceMoveMarkers: true },
    ]);
    expect(fake.editor.focus).toHaveBeenCalledOnce();
  });

  it('sin selección no inserta', () => {
    const { handles, fake } = create();
    fake.editor.getSelection.mockReturnValue(null);
    handles.insertAtCursor('=1');
    expect(fake.editor.executeEdits).not.toHaveBeenCalled();
  });

  it('al desmontar libera el editor y sus suscripciones', () => {
    const { handles, fake } = create();
    handles.dispose();
    expect(fake.disposables.blur).toHaveBeenCalledOnce();
    expect(fake.disposables.change).toHaveBeenCalledOnce();
    expect(fake.editor.dispose).toHaveBeenCalledOnce();
  });
});

describe('marca de cambios', () => {
  it('un valor externo la limpia aunque coincida con lo que ya se veía', () => {
    const { fake, handles } = create();
    fake.type('abcd');
    handles.updateValue('abcd');
    expect(fake.dirty.set).toHaveBeenLastCalledWith(false);
  });
});
