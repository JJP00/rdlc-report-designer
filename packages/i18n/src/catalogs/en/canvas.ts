export const canvas = {
  a11y: {
    selection: '{id}, x {x}, y {y}',
    pageLabel: 'Report page, {count, plural, one {1 element} other {# elements}}',
    emptyPage: 'The page has no elements',
    keyboardHelp:
      'Use Tab to move through the elements, the arrow keys to move the selection, F2 to edit its text, and Esc to leave the canvas.',
  },
  ruler: {
    dragHint: '{label} (drag on the ruler)',
  },
  pageResize: {
    header: 'Header height',
    body: 'Body height',
    footer: 'Footer height',
    section: 'Report width',
    hint: '{label}: {size}',
  },
  margins: {
    left: 'Left margin',
    right: 'Right margin',
    top: 'Top margin',
    bottom: 'Bottom margin',
  },
  image: {
    placeholder: 'Image',
  },
  insert: {
    body: 'the body',
    pageHeader: 'the page header',
    pageFooter: 'the page footer',
    tablixCell: 'Cell {row},{col}',
    rectangle: 'the rectangle {id}',
    tablixHeader: 'the header of {id}',
    tablixCorner: 'the corner of {id}',
  },
} as const;
