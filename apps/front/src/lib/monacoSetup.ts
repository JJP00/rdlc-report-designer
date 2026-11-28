import * as monaco from 'monaco-editor/editor/editor.api';
import { type Translator } from '@rdlc-designer/i18n';
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon.css';
import '../../node_modules/monaco-editor/esm/vs/base/browser/ui/codicons/codicon/codicon-modifiers.css';
import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/editor/common/standaloneStrings.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard.js';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js';
import 'monaco-editor/editor/contrib/dnd/browser/dnd.js';
import 'monaco-editor/features/find/register.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/indentation/browser/indentation.js';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor.js';
import 'monaco-editor/editor/contrib/placeholderText/browser/placeholderText.contribution.js';
import 'monaco-editor/editor/contrib/snippet/browser/snippetController2.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import { getCompletionMeta } from './completionMeta';
import { mapCaret } from './draftHistory';
import { completionSuggestions, expressionCompletions, VB_KEYWORDS } from './expressionCatalog';

declare global {
  interface Window {
    MonacoEnvironment?: monaco.Environment;
  }
}

window.MonacoEnvironment = {
  getWorker: () => new editorWorker(),
};

export const RDLC_LANGUAGE_ID = 'rdlc-expr';
export const RDLC_CODE_LANGUAGE_ID = 'rdlc-code';

function isExpressionValue(value: string): boolean {
  return value.trimStart().startsWith('=');
}

function currentThemeName(): 'rdlc-light' | 'rdlc-dark' {
  return document.documentElement.classList.contains('dark') ? 'rdlc-dark' : 'rdlc-light';
}

let themeObserver: MutationObserver | null = null;

function watchDocumentTheme(): void {
  if (themeObserver) return;
  themeObserver = new MutationObserver(() => monaco.editor.setTheme(currentThemeName()));
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}

function overflowWidgetsHost(): HTMLElement {
  let host = document.querySelector<HTMLElement>('[data-rdlc-overflow-widgets]');
  if (!host) {
    host = document.createElement('div');
    host.className = 'monaco-editor';
    host.setAttribute('data-rdlc-overflow-widgets', '');
    Object.assign(host.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      zIndex: '9999',
      pointerEvents: 'auto',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(host);
  }
  return host;
}

const KEYWORD_SET = new Set(VB_KEYWORDS.map((keyword) => keyword.toLowerCase()));

let registered = false;

function registerRdlcLanguage(t: Translator['t']): void {
  if (registered) return;
  registered = true;

  const builtins = new Set(
    expressionCompletions({ code: { text: '', functions: [] }, fields: [], parameters: [] }, t)
      .filter((entry) => entry.kind === 'builtin')
      .map((entry) => entry.label.toLowerCase()),
  );

  monaco.languages.register({
    id: RDLC_LANGUAGE_ID,
    extensions: ['.vbexpr'],
    aliases: [t('lib.monaco.languageAlias'), 'rdlc'],
  });
  monaco.languages.register({
    id: RDLC_CODE_LANGUAGE_ID,
    aliases: [t('lib.monaco.languageAlias'), 'rdlc-code'],
  });

  const vbRules: monaco.languages.IMonarchLanguageRule[] = [
    [/'[^\n]*/, 'comment'],
    [/"([^"]|"")*"/, 'string'],
    [/\b(Fields|Parameters|Globals|User|ReportItems)!/, 'namespace'],
    [/\bCode(?=\s*[.!])/, 'namespace'],
    [
      /[A-Za-z_][A-Za-z0-9_]*/,
      {
        cases: {
          '@builtins': 'predefined',
          '@keywords': 'keyword',
          '@default': 'identifier',
        },
      },
    ],
    [/\d+(\.\d+)?([eE][-+]?\d+)?/, 'number'],
    [/[<>]=?|[=+\-*/\\&^]/, 'operator'],
    [/[(),.]/, 'delimiter'],
  ];
  const vbLanguage = {
    defaultToken: '',
    ignoreCase: true,
    builtins: [...builtins],
    keywords: [...KEYWORD_SET],
  };

  monaco.languages.setMonarchTokensProvider(RDLC_LANGUAGE_ID, {
    ...vbLanguage,
    tokenizer: {
      root: [
        [/\s+/, ''],
        [/=/, { token: 'operator', switchTo: '@expression' }],
        [/./, { token: '', switchTo: '@text' }],
      ],
      text: [[/.+/, '']],
      expression: vbRules,
    },
  } as monaco.languages.IMonarchLanguage);

  monaco.languages.setMonarchTokensProvider(RDLC_CODE_LANGUAGE_ID, {
    ...vbLanguage,
    tokenizer: { root: vbRules },
  } as monaco.languages.IMonarchLanguage);

  const languageConfiguration: monaco.languages.LanguageConfiguration = {
    comments: { lineComment: "'" },
    brackets: [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"', notIn: ['string', 'comment'] },
      { open: "'", close: "'", notIn: ['string', 'comment'] },
    ],
    surroundingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  };
  monaco.languages.setLanguageConfiguration(RDLC_LANGUAGE_ID, languageConfiguration);
  monaco.languages.setLanguageConfiguration(RDLC_CODE_LANGUAGE_ID, languageConfiguration);

  monaco.editor.defineTheme('rdlc-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'namespace', foreground: '7c3aed', fontStyle: 'bold' },
      { token: 'predefined', foreground: '0f766e' },
      { token: 'keyword', foreground: '1d4ed8' },
      { token: 'string', foreground: 'b45309' },
      { token: 'comment', foreground: '6b7280', fontStyle: 'italic' },
      { token: 'number', foreground: '9a3412' },
    ],
    colors: {
      'editor.background': '#ffffff',
    },
  });

  monaco.editor.defineTheme('rdlc-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'namespace', foreground: 'c4b5fd', fontStyle: 'bold' },
      { token: 'predefined', foreground: '5eead4' },
      { token: 'keyword', foreground: '93c5fd' },
      { token: 'string', foreground: 'fcd34d' },
      { token: 'comment', foreground: '9ca3af', fontStyle: 'italic' },
      { token: 'number', foreground: 'fdba74' },
    ],
    colors: {
      'editor.background': '#1e1e1e',
    },
  });

  watchDocumentTheme();

  const completionProvider: monaco.languages.CompletionItemProvider = {
    triggerCharacters: ['!', '.'],
    provideCompletionItems: (model, position) => {
      if (model.getLanguageId() === RDLC_LANGUAGE_ID && !isExpressionValue(model.getValue())) {
        return { suggestions: [] };
      }
      const meta = getCompletionMeta();
      if (!meta) return { suggestions: [] };

      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );

      return {
        suggestions: completionSuggestions(meta, t).map((entry) => ({
          label: entry.labelDetail
            ? { label: entry.label, detail: ` ${entry.labelDetail}` }
            : entry.label,
          kind: completionKind(entry.kind),
          insertText: entry.insertText,
          insertTextRules: entry.snippet
            ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
            : undefined,
          detail: entry.detail,
          sortText: entry.sortText,
          range,
        })),
      };
    },
  };
  monaco.languages.registerCompletionItemProvider(RDLC_LANGUAGE_ID, completionProvider);
  monaco.languages.registerCompletionItemProvider(RDLC_CODE_LANGUAGE_ID, completionProvider);
}

function completionKind(kind: string): monaco.languages.CompletionItemKind {
  switch (kind) {
    case 'field':
      return monaco.languages.CompletionItemKind.Field;
    case 'parameter':
      return monaco.languages.CompletionItemKind.Variable;
    case 'code':
      return monaco.languages.CompletionItemKind.Function;
    case 'user':
      return monaco.languages.CompletionItemKind.Value;
    case 'global':
      return monaco.languages.CompletionItemKind.Constant;
    default:
      return monaco.languages.CompletionItemKind.Method;
  }
}

export interface ExpressionEditorOptions {
  value: string;
  mode: 'expression' | 'code';
  ariaLabel: string;
  placeholder?: string;
  t: Translator['t'];
}

export type FocusCaret = 'all' | 'end';

export interface ExpressionEditorHandles {
  getValue(): string;
  updateValue(value: string): void;
  hasTextFocus(): boolean;
  insertAtCursor(text: string): void;
  focus(caret?: FocusCaret): void;
  setAriaLabel(label: string): void;
  dispose(): void;
}

export function createExpressionEditor(
  container: HTMLElement,
  options: ExpressionEditorOptions,
  callbacks: {
    onCommit(): void;
    onFocus(): void;
    onSubmit?(): void;
    onChange?(): void;
    onCancel?(): void;
  },
): ExpressionEditorHandles {
  const t = options.t;
  registerRdlcLanguage(t);
  watchDocumentTheme();

  const mode = options.mode;
  const editor = monaco.editor.create(container, {
    value: options.value,
    language: mode === 'code' ? RDLC_CODE_LANGUAGE_ID : RDLC_LANGUAGE_ID,
    placeholder: options.placeholder,
    theme: currentThemeName(),
    automaticLayout: true,
    fontSize: 12,
    fontFamily: 'Consolas, "Cascadia Mono", monospace',
    lineNumbers: mode === 'code' ? 'on' : 'off',
    lineDecorationsWidth: 6,
    glyphMargin: false,
    folding: mode === 'code',
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    overviewRulerLanes: 0,
    renderLineHighlight: 'none',
    wordWrap: 'on',
    tabSize: 4,
    padding: { top: 6, bottom: 6 },
    scrollbar: {
      vertical: mode === 'code' ? 'auto' : 'hidden',
      horizontal: 'hidden',
      alwaysConsumeMouseWheel: false,
    },
    quickSuggestions: { other: true, comments: false, strings: false },
    suggestOnTriggerCharacters: true,
    wordBasedSuggestions: 'off',
    fixedOverflowWidgets: true,
    overflowWidgetsDomNode: overflowWidgetsHost(),
    ariaLabel: options.ariaLabel,
  });

  const submit = callbacks.onSubmit ?? callbacks.onCommit;
  editor.addAction({
    id: 'rdlc-submit',
    label: t('lib.monaco.apply'),
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
    run: () => submit(),
  });
  if (mode === 'expression') {
    editor.addAction({
      id: 'rdlc-submit-enter',
      label: t('lib.monaco.applyEnter'),
      keybindings: [monaco.KeyCode.Enter],
      precondition: '!suggestWidgetVisible',
      run: () => submit(),
    });
  }

  let synced = options.value;
  const dirty = editor.createContextKey<boolean>('rdlcDirty', false);
  const changeSubscription = editor.onDidChangeModelContent((event) => {
    dirty.set(editor.getValue() !== synced);
    if (!event.isFlush) callbacks.onChange?.();
  });

  if (callbacks.onCancel) {
    const cancel = callbacks.onCancel;
    editor.addAction({
      id: 'rdlc-discard',
      label: t('lib.monaco.discard'),
      keybindings: [monaco.KeyCode.Escape],
      precondition: '!suggestWidgetVisible && rdlcDirty',
      run: () => {
        editor.setValue(synced);
        cancel();
      },
    });
  }

  const blurSubscription = editor.onDidBlurEditorText(() => callbacks.onCommit());
  editor.onDidFocusEditorText(() => callbacks.onFocus());

  return {
    getValue: () => editor.getValue(),
    updateValue: (value: string) => {
      const current = editor.getValue();
      if (current !== value) {
        const focused = editor.hasTextFocus();
        if (focused && current !== synced) return;
        const model = editor.getModel();
        const selection = editor.getSelection();
        const caret =
          focused && model && selection
            ? mapCaret(current, value, model.getOffsetAt(selection.getEndPosition()))
            : null;
        editor.setValue(value);
        const position = caret === null ? undefined : editor.getModel()?.getPositionAt(caret);
        if (position) editor.setPosition(position);
      }
      synced = value;
      dirty.set(false);
    },
    hasTextFocus: () => editor.hasTextFocus(),
    insertAtCursor: (expression: string) => insertAtCursor(editor, expression),
    focus: (caret?: FocusCaret) => {
      editor.focus();
      const model = editor.getModel();
      if (!model || !caret) return;
      const range = model.getFullModelRange();
      if (caret === 'all') editor.setSelection(range);
      else editor.setPosition(range.getEndPosition());
    },
    setAriaLabel: (label: string) => editor.updateOptions({ ariaLabel: label }),
    dispose: () => {
      blurSubscription.dispose();
      changeSubscription.dispose();
      editor.dispose();
    },
  };
}

function insertAtCursor(editor: monaco.editor.IStandaloneCodeEditor, expression: string): void {
  const selection = editor.getSelection();
  if (!selection) return;

  const isEmpty = editor.getValue().trim().length === 0;
  const text = isEmpty ? expression : expression.replace(/^=/, '');

  editor.executeEdits('rdlc-insert', [{ range: selection, text, forceMoveMarkers: true }]);
  editor.focus();
}
