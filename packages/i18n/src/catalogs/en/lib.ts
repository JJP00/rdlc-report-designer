export const lib = {
  app: {
    skipToCanvas: 'Skip to canvas',
    dropOverlay: 'Drop the .rdlc or .rdl file to open it',
    insertedInEditor: '{name} inserted in the editor',
    copiedToClipboard: '{name} copied to the clipboard: {expression}',
  },
  bench: {
    title: 'Canvas benchmark — {count} textboxes',
    repeat: 'Run again',
    stats:
      'p50 {p50} fps · p95 {p95} fps · min {min} fps · {frames} frames · mount {mount} ms · heap {heap}',
    notAvailable: 'n/a',
    mounting: 'Mounting…',
    measuring: 'Measuring simulated drag (3 s)…',
    hint: 'Open this page in Electron/Chromium to measure the real cost of the canvas.',
  },
  command: {
    dialogTitle: 'Command Palette',
    dialogDescription: 'Search for a command to run...',
  },
  dialog: {
    resizeAria: 'Resize dialog',
    resizeTitle: 'Drag to resize (double-click: original size)',
  },
  panel: {
    resizeTitle: 'Drag to resize (double-click: original size)',
    hierarchyAria: 'Hierarchy width',
    variablesAria: 'Variables width',
    inspectorAria: 'Properties width',
    problemsAria: 'Problems height',
  },
  numberInput: {
    increaseAria: '{label}: increase',
    decreaseAria: '{label}: decrease',
    increaseTitle: 'Increase (↑)',
    decreaseTitle: 'Decrease (↓)',
  },
  expression: {
    builtinDetail: 'RDL function',
  },
  monaco: {
    languageAlias: 'RDL expression',
    apply: 'Apply',
    applyEnter: 'Apply (Enter)',
    discard: 'Discard changes (Escape)',
  },
  ruler: {
    printable: 'Printable area',
    header: 'Page header',
    footer: 'Page footer',
  },
} as const;
