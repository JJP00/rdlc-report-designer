import { describe, expect, it } from 'vitest';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RdlcCommand } from '@rdlc-designer/contracts';
import { undoAll } from './command-test-utils.js';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandOutcome } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import type { RdlcNode } from '../../src/domain/document/tree/RdlcNode.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { LibXml2SchemaValidatorAdapter } from '../../src/infrastructure/validation/LibXml2SchemaValidatorAdapter.js';

/**
 * Grupos del Tablix: casos límite sobre un Tablix mínimo y controlado.
 * Rechazos (código, motivo, parámetros y documento intacto), forma exacta del
 * XML que escribe cada comando, no-ops sin inversos y undo byte-exacto.
 */

const adapter = new TrueFormatXmlAdapter();
const validator = new LibXml2SchemaValidatorAdapter(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../resources/rdl2016/ReportDefinition2016.xsd',
  ),
);

/* ------------------------------- fixtures -------------------------------- */

/** Hoja estática identificable (el marcador permite comprobar el orden). */
const leaf = (id: string): string =>
  `<TablixMember><DataElementName>${id}</DataElementName></TablixMember>`;

const members = (...inner: string[]): string => `<TablixMembers>${inner.join('')}</TablixMembers>`;

/** Miembro de grupo; sin `children` es un grupo hoja. */
function group(
  name: string,
  options: { body?: string; extra?: string; children?: string[] } = {},
): string {
  const body =
    options.body ?? `<GroupExpressions>${expr(`=Fields!${name}.Value`)}</GroupExpressions>`;
  const children = options.children ? members(...options.children) : '';
  return `<TablixMember><Group Name="${name}">${body}</Group>${options.extra ?? ''}${children}</TablixMember>`;
}

function expr(value: string): string {
  return `<GroupExpression>${value}</GroupExpression>`;
}

function textbox(name: string): string {
  return `<Textbox Name="${name}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>x</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox>`;
}

interface TablixOptions {
  rows?: number;
  columns?: number;
  rowMembers?: string[];
  columnMembers?: string[];
  /** Sustituyen la jerarquía entera (para documentos incompletos). */
  rowHierarchy?: string;
  columnHierarchy?: string;
  dataSets?: string;
}

function tablixXml(options: TablixOptions = {}): string {
  const rows = options.rows ?? 1;
  const columns = options.columns ?? 1;
  const statics = (count: number, prefix: string): string[] =>
    Array.from({ length: count }, (_, i) => leaf(`${prefix}${i}`));
  const rowHierarchy =
    options.rowHierarchy ??
    `<TablixRowHierarchy>${members(...(options.rowMembers ?? statics(rows, 'r')))}</TablixRowHierarchy>`;
  const columnHierarchy =
    options.columnHierarchy ??
    `<TablixColumnHierarchy>${members(...(options.columnMembers ?? statics(columns, 'c')))}</TablixColumnHierarchy>`;
  const tablixColumns = '<TablixColumn><Width>2cm</Width></TablixColumn>'.repeat(columns);
  const tablixRows = Array.from({ length: rows }, (_, r) => {
    const cells = Array.from(
      { length: columns },
      (_, c) =>
        `<TablixCell><CellContents>${textbox(`Cell_${r}_${c}`)}</CellContents></TablixCell>`,
    ).join('');
    return `<TablixRow><Height>0.6cm</Height><TablixCells>${cells}</TablixCells></TablixRow>`;
  }).join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">
  ${options.dataSets ?? ''}
  <ReportSections>
    <ReportSection>
      <Body>
        <ReportItems>
          <Tablix Name="T"><TablixBody><TablixColumns>${tablixColumns}</TablixColumns><TablixRows>${tablixRows}</TablixRows></TablixBody>${columnHierarchy}${rowHierarchy}</Tablix>
        </ReportItems>
        <Height>5cm</Height>
      </Body>
      <Width>10cm</Width>
      <Page />
    </ReportSection>
  </ReportSections>
</Report>`;
}

function openXml(options: TablixOptions = {}) {
  const xml = tablixXml(options);
  const doc = adapter.parse(xml);
  const ctx = { root: doc.root, index: DocumentIndex.build(doc.root) };
  const tablix = (): RdlcNode => ctx.index.get('T')!;
  const rootMembers = (axis: 'row' | 'column' = 'row'): RdlcNode[] =>
    tablix()
      .child(axis === 'row' ? 'TablixRowHierarchy' : 'TablixColumnHierarchy')!
      .child('TablixMembers')!
      .children('TablixMember');
  return {
    doc,
    ctx,
    rootMembers,
    xml: adapter.serialize(doc),
    /** `<Group>` del primer miembro raíz de filas. */
    group: (): RdlcNode => rootMembers()[0]!.child('Group')!,
    member: (): RdlcNode => rootMembers()[0]!,
  };
}

/** Resumen exacto de un subárbol: `Tag#Name(Hijo[texto] …)`. */
function outline(node: RdlcNode): string {
  const name = node.attribute('Name');
  const head = name ? `${node.tagName}#${name}` : node.tagName;
  const children = node.children();
  if (children.length > 0) return `${head}(${children.map(outline).join(' ')})`;
  const text = node.text()?.trim();
  return text ? `${head}[${text}]` : head;
}

function applied(ctx: Parameters<typeof applyCommand>[0], command: RdlcCommand): CommandOutcome {
  const result = applyCommand(ctx, command);
  if (result.isLeft()) throw new Error(`rechazado: ${result.value.reason}`);
  return result.value;
}

/**
 * Aplica un comando que cambia el documento: pide proyección completa
 * (`snapshotOut`), valida contra el XSD, ejecuta `check` y comprueba que el
 * undo devuelve los bytes originales.
 */
function roundTrip(
  options: TablixOptions,
  command: RdlcCommand,
  check: (fixture: ReturnType<typeof openXml>) => void,
): void {
  const fixture = openXml(options);
  const outcome = applied(fixture.ctx, command);
  expect(outcome.snapshotOut).toBe(true);
  check(fixture);
  expect(validator.validate(adapter.serialize(fixture.doc)).problems).toEqual([]);
  expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
  expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
}

/** No-op: sin inversos, sin proyección y documento intacto. */
function expectNoop(options: TablixOptions, command: RdlcCommand): void {
  const fixture = openXml(options);
  expect(applied(fixture.ctx, command)).toEqual({ inverse: [] });
  expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
}

function expectRejected(
  options: TablixOptions,
  command: RdlcCommand,
  reason: string,
  params?: Record<string, string | number>,
): void {
  const fixture = openXml(options);
  const result = applyCommand(fixture.ctx, command);
  expect(result.isLeft()).toBe(true);
  if (!result.isLeft()) return;
  expect(result.value.code).toBe('E_COMMAND_REJECTED');
  expect(result.value.reason).toBe(reason);
  expect(result.value.params).toEqual(params);
  expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
}

describe('fixture mínimo', () => {
  it('es válido contra el XSD', () => {
    const { xml } = openXml({ rows: 2, columns: 2 });
    expect(validator.validate(xml).problems).toEqual([]);
  });
});

/* -------------------- rechazos comunes (buscar grupo) -------------------- */

const GROUP_COMMANDS: {
  name: string;
  build: (id: string, axis: 'row' | 'column', path: number[]) => RdlcCommand;
}[] = [
  {
    name: 'setGroupExpression',
    build: (id, axis, path) => ({ cmd: 'setGroupExpression', id, axis, path, expression: '=1' }),
  },
  {
    name: 'setGroupExpressions',
    build: (id, axis, path) => ({
      cmd: 'setGroupExpressions',
      id,
      axis,
      path,
      expressions: ['=1'],
    }),
  },
  {
    name: 'setGroupName',
    build: (id, axis, path) => ({ cmd: 'setGroupName', id, axis, path, name: 'Nuevo' }),
  },
  {
    name: 'deleteRowGroup',
    build: (id, axis, path) => ({ cmd: 'deleteRowGroup', id, axis, path }),
  },
  {
    name: 'setGroupPageBreaks',
    build: (id, axis, path) => ({
      cmd: 'setGroupPageBreaks',
      id,
      axis,
      path,
      between: true,
      start: false,
      end: false,
    }),
  },
  {
    name: 'setGroupPageName',
    build: (id, axis, path) => ({ cmd: 'setGroupPageName', id, axis, path, pageName: 'P' }),
  },
  {
    name: 'setGroupSorting',
    build: (id, axis, path) => ({
      cmd: 'setGroupSorting',
      id,
      axis,
      path,
      sorts: [{ expression: '=1' }],
    }),
  },
];

describe.each(GROUP_COMMANDS)('$name · rechazos al localizar el grupo', ({ build }) => {
  it('tablix inexistente', () => {
    expectRejected({}, build('Nope', 'row', [0]), 'itemMissing', { id: 'Nope' });
  });

  it.each([
    ['row', { rowHierarchy: '' }, 'tablixHasNoRowHierarchy'],
    ['column', { columnHierarchy: '' }, 'tablixHasNoColumnHierarchy'],
  ] as const)('sin jerarquía en el eje %s', (axis, options, reason) => {
    expectRejected(options, build('T', axis, [0]), reason, { id: 'T' });
  });

  it.each([
    ['row', 'rowPathMissing'],
    ['column', 'columnPathMissing'],
  ] as const)('ruta inexistente en el eje %s', (axis, reason) => {
    expectRejected({}, build('T', axis, [3, 1]), reason, { id: 'T', path: '3.1' });
  });

  it('miembro estático', () => {
    expectRejected({}, build('T', 'row', [0]), 'notAGroup');
  });
});

describe('ruta que atraviesa una hoja', () => {
  // Regresión: [1, 0] resolvía al miembro [0] y borraba un grupo que nadie pidió.
  it('[1, 0] con [1] hoja no existe: se rechaza y no toca el grupo [0]', () => {
    expectRejected(
      { rows: 2, rowMembers: [group('G'), leaf('r1')] },
      { cmd: 'deleteRowGroup', id: 'T', axis: 'row', path: [1, 0] },
      'rowPathMissing',
      { id: 'T', path: '1.0' },
    );
  });
});

/* --------------------------- crear/extender ------------------------------ */

const AXES = [
  {
    axis: 'row',
    add: (id: string, index: number, expression = '=Fields!A.Value'): RdlcCommand => ({
      cmd: 'addRowGroup',
      id,
      row: index,
      expression,
    }),
    extend: (id: string, index: number, groupPath: number[]): RdlcCommand => ({
      cmd: 'addRowToGroup',
      id,
      row: index,
      groupPath,
    }),
    options: (list: string[], count: number): TablixOptions => ({ rows: count, rowMembers: list }),
    broken: (hierarchy: string): TablixOptions => ({ rowHierarchy: hierarchy }),
    wrap: (inner: string) => `<TablixRowHierarchy>${inner}</TablixRowHierarchy>`,
    position: (index: number) => ({ id: 'T', row: index }),
    reasons: {
      noHierarchy: 'tablixHasNoRowHierarchy',
      out: 'rowOutOfTablix',
      memberMissing: 'rowHierarchyMemberMissing',
      isThatGroup: 'rowIsThatGroup',
      isLeaf: 'rowGroupIsLeaf',
      alreadyIn: 'rowAlreadyInGroup',
      contiguous: 'onlyContiguousRows',
      onlyLeaf: 'rowOnlyLeafInGroup',
    },
  },
  {
    axis: 'column',
    add: (id: string, index: number, expression = '=Fields!A.Value'): RdlcCommand => ({
      cmd: 'addColumnGroup',
      id,
      column: index,
      expression,
    }),
    extend: (id: string, index: number, groupPath: number[]): RdlcCommand => ({
      cmd: 'addColumnToGroup',
      id,
      column: index,
      groupPath,
    }),
    options: (list: string[], count: number): TablixOptions => ({
      columns: count,
      columnMembers: list,
    }),
    broken: (hierarchy: string): TablixOptions => ({ columnHierarchy: hierarchy }),
    wrap: (inner: string) => `<TablixColumnHierarchy>${inner}</TablixColumnHierarchy>`,
    position: (index: number) => ({ id: 'T', column: index }),
    reasons: {
      noHierarchy: 'tablixHasNoColumnHierarchy',
      out: 'columnOutOfTablix',
      memberMissing: 'columnHierarchyMemberMissing',
      isThatGroup: 'columnIsThatGroup',
      isLeaf: 'columnGroupIsLeaf',
      alreadyIn: 'columnAlreadyInGroup',
      contiguous: 'onlyContiguousColumns',
      onlyLeaf: 'columnOnlyLeafInGroup',
    },
  },
] as const;

describe.each(AXES)('crear y extender grupos · eje $axis', (spec) => {
  const { add, extend, reasons } = spec;

  it.each([
    ['crear', add('Nope', 0)],
    ['extender', extend('Nope', 0, [0])],
  ])('%s: tablix inexistente', (_, command) => {
    expectRejected({}, command, 'itemMissing', { id: 'Nope' });
  });

  it.each([
    ['sin jerarquía', ''],
    ['jerarquía sin TablixMembers', spec.wrap('')],
  ])('%s: se rechaza al crear y al extender', (_, hierarchy) => {
    for (const command of [add('T', 0), extend('T', 0, [0])]) {
      expectRejected(spec.broken(hierarchy), command, reasons.noHierarchy, { id: 'T' });
    }
  });

  it('el índice igual al número de hojas del body ya está fuera', () => {
    for (const command of [add('T', 1), extend('T', 1, [0])]) {
      expectRejected({}, command, reasons.out, spec.position(1));
    }
  });

  it('body con más hojas que la jerarquía: se rechaza sin tocar nada', () => {
    const options = spec.options([leaf('a')], 2);
    for (const command of [add('T', 1), extend('T', 1, [0])]) {
      expectRejected(options, command, reasons.memberMissing, spec.position(1));
    }
  });

  // Hojas del body: 0=a · 1..2=G(b, c) · 3=H (grupo hoja) · 4=W(d) · 5=e
  const nested = spec.options(
    [
      leaf('a'),
      group('G', { children: [leaf('b'), leaf('c')] }),
      group('H'),
      group('W', { children: [leaf('d')] }),
      leaf('e'),
    ],
    6,
  );

  it.each([
    ['destino inexistente', 0, [9], 'notAGroup'],
    ['destino estático', 1, [0], 'notAGroup'],
    ['la hoja es el propio grupo', 3, [2], reasons.isThatGroup],
    ['destino grupo hoja', 4, [2], reasons.isLeaf],
    ['última hoja ya incluida', 2, [1], reasons.alreadyIn],
    ['no contigua (detrás)', 4, [1], reasons.contiguous],
  ] as const)('extender: %s', (_, index, groupPath, reason) => {
    expectRejected(nested, extend('T', index, [...groupPath]), reason);
  });

  it('extender: no se puede vaciar el grupo del que sale la hoja', () => {
    expectRejected(
      spec.options(
        [group('G', { children: [leaf('a')] }), group('K', { children: [leaf('b')] })],
        2,
      ),
      extend('T', 1, [0]),
      reasons.onlyLeaf,
    );
  });

  it.each([
    ['anterior pasa a ser la primera', 0, ['a', 'b', 'c']],
    ['siguiente pasa a ser la última', 3, ['b', 'c', 'd']],
  ] as const)('extender: la hoja %s del grupo', (_, index, expected) => {
    const options = spec.options(
      [leaf('a'), group('G', { children: [leaf('b'), leaf('c')] }), leaf('d')],
      4,
    );
    // El grupo está en [1] antes de mover; si sale la hoja anterior baja a [0].
    const fixture = openXml(options);
    const outcome = applied(fixture.ctx, extend('T', index, [1]));
    expect(outcome.snapshotOut).toBe(true);
    const target = fixture.rootMembers(spec.axis).find((member) => member.child('Group'))!;
    expect(
      target
        .child('TablixMembers')!
        .children('TablixMember')
        .map((member) => member.child('DataElementName')?.text()),
    ).toEqual(expected);
    expect(validator.validate(adapter.serialize(fixture.doc)).problems).toEqual([]);
    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });

  it('extender: una hoja puede salir de otro grupo que conserva más hojas', () => {
    const options = spec.options(
      [group('G', { children: [leaf('a')] }), group('K', { children: [leaf('b'), leaf('c')] })],
      3,
    );
    roundTrip(options, extend('T', 1, [0]), ({ rootMembers }) => {
      expect(
        rootMembers(spec.axis).map((member) =>
          member
            .child('TablixMembers')!
            .children('TablixMember')
            .map((child) => child.child('DataElementName')?.text()),
        ),
      ).toEqual([['a', 'b'], ['c']]);
    });
  });

  it('crear escribe Group, SortExpressions ascendente y la hoja como detalle', () => {
    roundTrip(spec.options([leaf('a')], 1), add('T', 0, ' Fields!City.Value '), (fixture) => {
      expect(outline(fixture.rootMembers(spec.axis)[0]!)).toBe(
        'TablixMember(Group#City(GroupExpressions(GroupExpression[=Fields!City.Value])) ' +
          'SortExpressions(SortExpression(Value[=Fields!City.Value])) ' +
          'TablixMembers(TablixMember(DataElementName[a])))',
      );
    });
  });
});

describe('addRowGroup · nombre del grupo nuevo', () => {
  const createdName = (expression: string, options: TablixOptions = {}): string | undefined => {
    const fixture = openXml(options);
    applied(fixture.ctx, { cmd: 'addRowGroup', id: 'T', row: 0, expression });
    return fixture.group().attribute('Name');
  };

  it.each([
    ['primer campo de la expresión', '=Year(Fields!Fecha.Value)', 'Fecha'],
    ['sin campos: expresión saneada', '=Parameters!Year.Value', 'Parameters_Year_Value'],
    ['una racha de símbolos es un solo guion bajo', '=Today() + Now()', 'Today_Now'],
    ['sin guiones bajos en los extremos', '=(__Total__)', 'Total'],
    ['solo símbolos: nombre genérico', '="-"', 'Group'],
    ['recortado a 48 caracteres', `=${'a'.repeat(60)}`, 'a'.repeat(48)],
  ])('%s', (_, expression, expected) => {
    expect(createdName(expression)).toBe(expected);
  });

  it('numera hasta encontrar un nombre libre, sin distinguir mayúsculas', () => {
    const options: TablixOptions = {
      rows: 3,
      rowMembers: [leaf('a'), group('city'), group('CITY1')],
    };
    expect(createdName('=Fields!City.Value', options)).toBe('City2');
  });

  it.each([
    [
      'un DataSet',
      {
        dataSets:
          '<DataSets><DataSet Name="Ventas"><Query><DataSourceName>D</DataSourceName><CommandText /></Query></DataSet></DataSets>',
      },
      '=Fields!Ventas.Value',
      'Ventas1',
    ],
    ['un report item', {}, '=Fields!Cell_0_0.Value', 'Cell_0_01'],
  ])('no reutiliza el nombre de %s', (_, options, expression, expected) => {
    expect(createdName(expression, options)).toBe(expected);
  });
});

/* ----------------------------- expresiones ------------------------------- */

describe('setGroupExpression / setGroupExpressions', () => {
  const at = { id: 'T', axis: 'row', path: [0] } as const;
  const one = (expression: string): RdlcCommand => ({
    cmd: 'setGroupExpression',
    ...at,
    path: [0],
    expression,
  });
  const many = (...expressions: string[]): RdlcCommand => ({
    cmd: 'setGroupExpressions',
    ...at,
    path: [0],
    expressions,
  });
  const sorted = (...values: string[]): string =>
    `<SortExpressions>${values.map((v) => `<SortExpression><Value>${v}</Value></SortExpression>`).join('')}</SortExpressions>`;

  it('repetir la misma expresión (con o sin `=`) es un no-op', () => {
    expectNoop({ rowMembers: [group('G')] }, one(' Fields!G.Value '));
  });

  it.each([
    ['setGroupExpression', one('=Fields!X.Value')],
    ['setGroupExpressions', many('=Fields!X.Value')],
  ])('%s crea GroupExpressions en un grupo de detalle que no las tenía', (_, command) => {
    roundTrip(
      { rowMembers: [group('G', { body: '<PageName>P</PageName>', extra: sorted('=1') })] },
      command,
      (fixture) => {
        expect(outline(fixture.group())).toBe(
          'Group#G(GroupExpressions(GroupExpression[=Fields!X.Value]) PageName[P])',
        );
        // No había expresión anterior que espejar: la ordenación no cambia.
        expect(outline(fixture.member().child('SortExpressions')!)).toBe(
          'SortExpressions(SortExpression(Value[=1]))',
        );
      },
    );
  });

  it('GroupExpressions nuevo va detrás de DocumentMapLabel', () => {
    roundTrip(
      { rowMembers: [group('G', { body: '<DocumentMapLabel>m</DocumentMapLabel>' })] },
      one('=2'),
      (fixture) => {
        expect(outline(fixture.group())).toBe(
          'Group#G(DocumentMapLabel[m] GroupExpressions(GroupExpression[=2]))',
        );
      },
    );
  });

  it.each([
    ['crece', ['=1', '=2'], ['=1', '=3', '=4']],
    ['encoge', ['=1', '=2', '=3'], ['=9']],
  ])('la lista %s reutilizando el mismo contenedor', (_, before, after) => {
    roundTrip(
      {
        rowMembers: [
          group('G', { body: `<GroupExpressions>${before.map(expr).join('')}</GroupExpressions>` }),
        ],
      },
      many(...after),
      (fixture) => {
        expect(outline(fixture.group())).toBe(
          `Group#G(GroupExpressions(${after.map((v) => `GroupExpression[${v}]`).join(' ')}))`,
        );
      },
    );
  });

  it('solo reescribe las ordenaciones que espejaban la primera expresión', () => {
    roundTrip(
      { rowMembers: [group('G', { extra: sorted('=Fields!Otro.Value', '=Fields!G.Value') })] },
      many('=Fields!N.Value'),
      (fixture) => {
        expect(
          fixture
            .member()
            .child('SortExpressions')!
            .children('SortExpression')
            .map((sort) => sort.child('Value')!.text()),
        ).toEqual(['=Fields!Otro.Value', '=Fields!N.Value']);
      },
    );
  });
});

/* -------------------------------- nombre --------------------------------- */

describe('setGroupName · unicidad', () => {
  const rows: TablixOptions = { rows: 2, rowMembers: [group('Uno'), group('Dos')] };
  const rename = (name: string): RdlcCommand => ({
    cmd: 'setGroupName',
    id: 'T',
    axis: 'row',
    path: [0],
    name,
  });

  it.each(['Dos', 'DOS', 'Cell_0_0'])('«%s» ya está en uso', (name) => {
    expectRejected(rows, rename(name), 'nameTaken', { name });
  });

  it.each(['UNO', 'uno'])(
    'cambiar solo las mayúsculas del propio nombre (%s) se admite',
    (name) => {
      roundTrip(rows, rename(name), (fixture) => {
        expect(fixture.group().attribute('Name')).toBe(name);
      });
    },
  );

  it('recorta los blancos y repetir el nombre actual es un no-op', () => {
    expectNoop(rows, rename('  Uno  '));
    roundTrip(rows, rename('  Tres '), (fixture) => {
      expect(fixture.group().attribute('Name')).toBe('Tres');
    });
  });
});

/* --------------------------- quitar el grupo ----------------------------- */

describe('deleteRowGroup · cabecera sin report items', () => {
  const header = (contents: string): TablixOptions => ({
    rowMembers: [
      group('G', {
        extra: `<TablixHeader><Size>1cm</Size><CellContents>${contents}</CellContents></TablixHeader>`,
        children: [leaf('a')],
      }),
    ],
  });
  const remove: RdlcCommand = { cmd: 'deleteRowGroup', id: 'T', axis: 'row', path: [0] };

  it.each(['<ColSpan>2</ColSpan>', '<RowSpan>2</RowSpan>'])(
    'solo %s no cuenta como contenido',
    (contents) => {
      roundTrip(header(contents), remove, (fixture) => {
        expect(fixture.rootMembers().map(outline)).toEqual(['TablixMember(DataElementName[a])']);
      });
    },
  );

  it('un item junto al ColSpan sí es contenido', () => {
    expectRejected(
      header(`${textbox('Cab')}<ColSpan>2</ColSpan>`),
      remove,
      'groupHeaderHasContent',
    );
  });
});

describe('deleteRowGroup · grupo hoja', () => {
  it('quita Group y SortExpressions y deja la hoja con el resto de sus propiedades', () => {
    const sorts =
      '<SortExpressions><SortExpression><Value>=1</Value></SortExpression></SortExpressions>';
    roundTrip(
      { rowMembers: [group('G', { extra: `${sorts}<DataElementName>d</DataElementName>` })] },
      { cmd: 'deleteRowGroup', id: 'T', axis: 'row', path: [0] },
      (fixture) => {
        expect(outline(fixture.member())).toBe('TablixMember(DataElementName[d])');
      },
    );
  });
});

/* ---------------------------- saltos de página --------------------------- */

describe('setGroupPageBreaks · forma exacta del XML', () => {
  const rows = (body: string): TablixOptions => ({ rowMembers: [group('G', { body })] });
  const breaks = (
    flags: Partial<{ between: boolean; start: boolean; end: boolean; resetPageNumber: boolean }>,
  ): RdlcCommand => ({
    cmd: 'setGroupPageBreaks',
    id: 'T',
    axis: 'row',
    path: [0],
    between: false,
    start: false,
    end: false,
    ...flags,
  });
  const pageBreak = (inner: string): string => `<PageBreak>${inner}</PageBreak>`;
  const location = (value: string): string => `<BreakLocation>${value}</BreakLocation>`;
  const reset = (value: string): string => `<ResetPageNumber>${value}</ResetPageNumber>`;
  const groupOutline = (fixture: ReturnType<typeof openXml>): string => outline(fixture.group());

  it.each([
    ['omitido', {}],
    ['false', { resetPageNumber: false }],
  ])('PageBreak nuevo con resetPageNumber %s: solo BreakLocation', (_, flags) => {
    roundTrip(rows('<PageName>P</PageName>'), breaks({ end: true, ...flags }), (fixture) => {
      expect(groupOutline(fixture)).toBe('Group#G(PageBreak(BreakLocation[End]) PageName[P])');
    });
  });

  it.each([
    ['DocumentMapLabel', '<DocumentMapLabel>m</DocumentMapLabel>'],
    [
      'GroupExpressions',
      '<GroupExpressions><GroupExpression>m</GroupExpression></GroupExpressions>',
    ],
    [
      'ReGroupExpressions',
      '<ReGroupExpressions><GroupExpression>m</GroupExpression></ReGroupExpressions>',
    ],
  ])('PageBreak y PageName nuevos van detrás de %s', (tag, before) => {
    const tail = '<DataElementName>d</DataElementName>';
    const commands: [RdlcCommand, string][] = [
      [breaks({ start: true }), 'PageBreak'],
      [{ cmd: 'setGroupPageName', id: 'T', axis: 'row', path: [0], pageName: 'P' }, 'PageName'],
    ];
    for (const [command, added] of commands) {
      roundTrip(rows(before + tail), command, (fixture) => {
        expect(
          fixture
            .group()
            .children()
            .map((child) => child.tagName),
        ).toEqual([tag, added, 'DataElementName']);
      });
    }
  });

  it.each([
    ['sin saltos y sin opciones', '', {}],
    ['el mismo salto', pageBreak(location('End')), { end: true }],
    [
      'el mismo salto y reset',
      pageBreak(location('Start') + reset('true')),
      { start: true, resetPageNumber: true },
    ],
    [
      'quitar un reset que no existe',
      pageBreak(location('Start')),
      { start: true, resetPageNumber: false },
    ],
  ])('no-op: %s', (_, body, flags) => {
    expectNoop(rows(body + '<PageName>P</PageName>'), breaks(flags));
  });

  it('quitar todos los saltos pide proyección y los restaura al deshacer', () => {
    roundTrip(
      rows(pageBreak(location('Start')) + pageBreak(location('End')) + '<PageName>P</PageName>'),
      breaks({}),
      (fixture) => {
        expect(groupOutline(fixture)).toBe('Group#G(PageName[P])');
      },
    );
  });

  it.each([
    ['sin ResetPageNumber previo no se inventa', location('Start'), 'BreakLocation[End]'],
    [
      'un ResetPageNumber false se conserva tal cual',
      location('Start') + reset('false'),
      'BreakLocation[End] ResetPageNumber[false]',
    ],
  ])('omitido: %s', (_, inner, expected) => {
    roundTrip(rows(pageBreak(inner)), breaks({ end: true }), (fixture) => {
      expect(groupOutline(fixture)).toBe(`Group#G(PageBreak(${expected}))`);
    });
  });

  it('resetPageNumber true corrige un false existente (y el undo lo devuelve)', () => {
    roundTrip(
      rows(pageBreak(location('Start') + reset('false'))),
      breaks({ start: true, resetPageNumber: true }),
      (fixture) => {
        expect(groupOutline(fixture)).toBe(
          'Group#G(PageBreak(BreakLocation[Start] ResetPageNumber[true]))',
        );
      },
    );
  });

  it('resetPageNumber true se añade detrás de BreakLocation en un salto existente', () => {
    roundTrip(
      rows(pageBreak(location('Start') + '<Disabled>false</Disabled>')),
      breaks({ start: true, resetPageNumber: true }),
      (fixture) => {
        expect(groupOutline(fixture)).toBe(
          'Group#G(PageBreak(BreakLocation[Start] ResetPageNumber[true] Disabled[false]))',
        );
      },
    );
  });

  it('al fusionar conserva el primer PageBreak con salto real, no el None', () => {
    roundTrip(
      rows(
        pageBreak(location('None') + '<Disabled>true</Disabled>') +
          pageBreak(location('End') + '<Disabled>false</Disabled>'),
      ),
      breaks({ start: true }),
      (fixture) => {
        expect(groupOutline(fixture)).toBe(
          'Group#G(PageBreak(BreakLocation[Start] Disabled[false]))',
        );
      },
    );
  });

  it.each(['Start', 'End', 'Between', 'StartAndEnd'])(
    'un PageBreak %s tiene prioridad sobre uno None anterior',
    (value) => {
      roundTrip(
        rows(
          pageBreak(location('None') + '<Disabled>true</Disabled>') +
            pageBreak(location(value) + '<Disabled>false</Disabled>'),
        ),
        breaks({ between: true }),
        (fixture) => {
          expect(groupOutline(fixture)).toBe(
            'Group#G(PageBreak(BreakLocation[Between] Disabled[false]))',
          );
        },
      );
    },
  );

  it('completa un PageBreak sin BreakLocation', () => {
    const fixture = openXml(rows(pageBreak('<Disabled>false</Disabled>')));
    const outcome = applied(fixture.ctx, breaks({ start: true }));
    expect(groupOutline(fixture)).toBe('Group#G(PageBreak(BreakLocation[Start] Disabled[false]))');
    expect(validator.validate(adapter.serialize(fixture.doc)).problems).toEqual([]);
    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });

  it('deja un solo BreakLocation si el fichero traía varios', () => {
    const fixture = openXml(rows(pageBreak(location('Start') + location('End'))));
    const outcome = applied(fixture.ctx, breaks({ start: true }));
    expect(groupOutline(fixture)).toBe('Group#G(PageBreak(BreakLocation[Start]))');
    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });
});

describe('setGroupPageName · casos sin cambio y edición', () => {
  const rows = (body: string): TablixOptions => ({ rowMembers: [group('G', { body })] });
  const named = (pageName: string): RdlcCommand => ({
    cmd: 'setGroupPageName',
    id: 'T',
    axis: 'row',
    path: [0],
    pageName,
  });

  it.each([
    ['quitar un nombre que no existe', '<DataElementName>d</DataElementName>', ''],
    ['repetir el nombre actual', '<PageName>P</PageName>', 'P'],
  ])('no-op: %s', (_, body, pageName) => {
    expectNoop(rows(body), named(pageName));
  });

  it('cambia el texto en el mismo PageName', () => {
    roundTrip(rows('<PageName>P</PageName>'), named('Q'), (fixture) => {
      expect(outline(fixture.group())).toBe('Group#G(PageName[Q])');
    });
  });
});

/* ------------------------------ ordenación ------------------------------- */

describe('setGroupSorting · reconcilia la lista existente', () => {
  const sort = (value: string, direction?: string): string =>
    `<SortExpression><Value>${value}</Value>${direction ? `<Direction>${direction}</Direction>` : ''}</SortExpression>`;
  const rows = (...sorts: string[]): TablixOptions => ({
    rowMembers: [group('G', { extra: `<SortExpressions>${sorts.join('')}</SortExpressions>` })],
  });
  const sorting = (
    ...sorts: { expression: string; direction?: 'Ascending' | 'Descending' }[]
  ): RdlcCommand => ({ cmd: 'setGroupSorting', id: 'T', axis: 'row', path: [0], sorts });
  const sortOutlines = (fixture: ReturnType<typeof openXml>): string[] =>
    fixture.member().children('SortExpressions').map(outline);

  it.each([
    [
      'cambia el valor',
      rows(sort('=1')),
      sorting({ expression: ' 2 ' }),
      'SortExpression(Value[=2])',
    ],
    [
      'Descending → ascendente quita Direction',
      rows(sort('=1', 'Descending')),
      sorting({ expression: '=1', direction: 'Ascending' }),
      'SortExpression(Value[=1])',
    ],
    [
      'sin dirección es ascendente (quita Direction)',
      rows(sort('=1', 'Descending')),
      sorting({ expression: '=1' }),
      'SortExpression(Value[=1])',
    ],
    [
      'un Ascending explícito pasa a Descending sin duplicar el nodo',
      rows(sort('=1', 'Ascending')),
      sorting({ expression: '=1', direction: 'Descending' }),
      'SortExpression(Value[=1] Direction[Descending])',
    ],
    [
      'Descending se mantiene sin duplicarse',
      rows(sort('=1', 'Descending')),
      sorting({ expression: '=1', direction: 'Descending' }),
      'SortExpression(Value[=1] Direction[Descending])',
    ],
    [
      'la lista crece',
      rows(sort('=1')),
      sorting({ expression: '=1' }, { expression: '=2', direction: 'Descending' }),
      'SortExpression(Value[=1]) SortExpression(Value[=2] Direction[Descending])',
    ],
    [
      'la lista encoge',
      rows(sort('=1'), sort('=2'), sort('=3')),
      sorting({ expression: '=3' }),
      'SortExpression(Value[=3])',
    ],
  ])('%s', (_, options, command, expected) => {
    roundTrip(options, command, (fixture) => {
      expect(sortOutlines(fixture)).toEqual([`SortExpressions(${expected})`]);
    });
  });

  it('un bloque nuevo queda detrás de Group', () => {
    roundTrip(
      { rowMembers: [group('G', { children: [leaf('a')] })] },
      sorting({ expression: '=1' }),
      (fixture) => {
        expect(
          fixture
            .member()
            .children()
            .map((child) => child.tagName),
        ).toEqual(['Group', 'SortExpressions', 'TablixMembers']);
      },
    );
  });

  it('una lista vacía quita el bloque entero', () => {
    roundTrip(rows(sort('=1'), sort('=2')), sorting(), (fixture) => {
      expect(sortOutlines(fixture)).toEqual([]);
    });
  });

  it('vaciar un grupo sin ordenación no toca el documento', () => {
    const fixture = openXml({ rowMembers: [group('G')] });
    expect(applied(fixture.ctx, sorting()).inverse).toEqual([]);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });

  it('una expresión en blanco rechaza la lista entera', () => {
    expectRejected(
      rows(sort('=1')),
      sorting({ expression: '=2' }, { expression: ' = ' }),
      'sortExpressionEmpty',
    );
  });
});

/* ------------------------ valores que no cambian ------------------------- */

describe('grupos · reenviar los valores actuales no marca el documento como modificado', () => {
  const current: TablixOptions = {
    rowMembers: [
      group('G', {
        body: `<GroupExpressions>${expr('=1')}${expr('=2')}</GroupExpressions>`,
        extra:
          '<SortExpressions><SortExpression><Value>=1</Value><Direction>Descending</Direction></SortExpression><SortExpression><Value>=2</Value></SortExpression></SortExpressions>',
      }),
    ],
  };

  it.each([
    [
      'setGroupExpressions',
      { cmd: 'setGroupExpressions', id: 'T', axis: 'row', path: [0], expressions: ['=1', '=2'] },
    ],
    [
      'setGroupSorting',
      {
        cmd: 'setGroupSorting',
        id: 'T',
        axis: 'row',
        path: [0],
        sorts: [{ expression: '=1', direction: 'Descending' }, { expression: '=2' }],
      },
    ],
  ] as [string, RdlcCommand][])('%s', (_, command) => {
    const fixture = openXml(current);
    const outcome = applied(fixture.ctx, command);

    // Sin cambios que guardar: la sesión no debe quedar «sin guardar».
    expect(fixture.doc.isDirty()).toBe(false);
    expect(outcome.inverse).toEqual([]);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });
});

/* ----------------------- documentos fuera del XSD ------------------------ */

describe('grupos · ficheros incompletos no se rompen ni se alteran de más', () => {
  const sorts = (inner: string): string =>
    `<SortExpressions><SortExpression>${inner}</SortExpression></SortExpressions>`;
  const setExpression = (expression: string): RdlcCommand => ({
    cmd: 'setGroupExpression',
    id: 'T',
    axis: 'row',
    path: [0],
    expression,
  });
  const sortOf = (fixture: ReturnType<typeof openXml>): string =>
    outline(fixture.member().child('SortExpressions')!);

  /** Aplica, comprueba el resultado y exige el undo byte-exacto (sin XSD). */
  function applyAndUndo(
    options: TablixOptions,
    command: RdlcCommand,
    check: (fixture: ReturnType<typeof openXml>) => void,
  ): void {
    const fixture = openXml(options);
    const outcome = applied(fixture.ctx, command);
    check(fixture);
    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  }

  it('sin expresión anterior, una ordenación con Value vacío no se da por espejada', () => {
    applyAndUndo(
      { rowMembers: [group('G', { body: '', extra: sorts('<Value />') })] },
      setExpression('=2'),
      (fixture) => {
        expect(sortOf(fixture)).toBe('SortExpressions(SortExpression(Value))');
      },
    );
  });

  it('al cambiar la expresión, una ordenación sin Value se deja como está', () => {
    applyAndUndo(
      { rowMembers: [group('G', { extra: sorts('<Direction>Descending</Direction>') })] },
      setExpression('=2'),
      (fixture) => {
        expect(sortOf(fixture)).toBe('SortExpressions(SortExpression(Direction[Descending]))');
      },
    );
  });

  it('setGroupSorting completa una ordenación sin Value, delante de Direction', () => {
    applyAndUndo(
      { rowMembers: [group('G', { extra: sorts('<Direction>Descending</Direction>') })] },
      {
        cmd: 'setGroupSorting',
        id: 'T',
        axis: 'row',
        path: [0],
        sorts: [{ expression: '=2', direction: 'Descending' }],
      },
      (fixture) => {
        expect(sortOf(fixture)).toBe(
          'SortExpressions(SortExpression(Value[=2] Direction[Descending]))',
        );
      },
    );
  });

  it('un Direction vacío sigue pasando a Descending al reaplicar tras deshacer', () => {
    const fixture = openXml({
      rowMembers: [group('G', { extra: sorts('<Value>=1</Value><Direction></Direction>') })],
    });
    const descending: RdlcCommand = {
      cmd: 'setGroupSorting',
      id: 'T',
      axis: 'row',
      path: [0],
      sorts: [{ expression: '=1', direction: 'Descending' }],
    };

    expect(undoAll(fixture.ctx, applied(fixture.ctx, descending)).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
    const again = applied(fixture.ctx, descending);

    expect(sortOf(fixture)).toBe(
      'SortExpressions(SortExpression(Value[=1] Direction[Descending]))',
    );
    expect(undoAll(fixture.ctx, again).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });

  it('un Group sin Name en el informe no impide crear otro grupo', () => {
    applyAndUndo(
      { rows: 2, rowMembers: [leaf('a'), '<TablixMember><Group /></TablixMember>'] },
      { cmd: 'addRowGroup', id: 'T', row: 0, expression: '=Fields!City.Value' },
      (fixture) => {
        expect(fixture.group().attribute('Name')).toBe('City');
      },
    );
  });

  it('un Height suelto en la cabecera no cuenta como report item al quitar el grupo', () => {
    const header =
      '<TablixHeader><Size>1cm</Size><CellContents><Height>1cm</Height></CellContents></TablixHeader>';
    applyAndUndo(
      { rowMembers: [group('G', { extra: header, children: [leaf('a')] })] },
      { cmd: 'deleteRowGroup', id: 'T', axis: 'row', path: [0] },
      (fixture) => {
        expect(fixture.rootMembers().map(outline)).toEqual(['TablixMember(DataElementName[a])']);
      },
    );
  });
});

/* -------------------------- fidelidad del undo --------------------------- */

describe('grupos · fidelidad del texto original', () => {
  const withRaw = (raw: string): TablixOptions => ({
    rowMembers: [group('G', { body: `<GroupExpressions>${expr(raw)}</GroupExpressions>` })],
  });
  const toTwo: RdlcCommand = {
    cmd: 'setGroupExpression',
    id: 'T',
    axis: 'row',
    path: [0],
    expression: '=2',
  };

  // BUG (`TrueFormatDocument.text()`/`setText`): el undo guarda el texto leído y
  // lo vuelve a escapar. Un `&quot;` vuelve como `"`; una referencia numérica no
  // se decodifica y vuelve como `&amp;#xA;`, que **cambia la expresión**.
  it.fails.each(['=&quot;a&quot;', '=1&#xA;+2'])(
    'deshacer una expresión escrita como %s recupera los bytes originales',
    (raw) => {
      const fixture = openXml(withRaw(raw));
      const outcome = applied(fixture.ctx, toTwo);

      expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
      expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
    },
  );

  // BUG (`TrueFormatDocument.setText`): con el texto en un CDATA, el valor nuevo
  // se añade detrás y la expresión queda `=1=2`.
  it.fails('editar una expresión escrita en CDATA la sustituye, no la concatena', () => {
    const fixture = openXml(withRaw('<![CDATA[=1]]>'));
    applied(fixture.ctx, toTwo);

    expect(adapter.serialize(fixture.doc)).toMatch(
      /<GroupExpression>(=2|<!\[CDATA\[=2\]\]>)<\/GroupExpression>/,
    );
  });

  // BUG: el inverso de un renombrado sobre un `<Group>` sin `Name` (fuera del
  // XSD) escribe `Name=""` en vez de quitar el atributo.
  it.fails('deshacer el renombrado de un Group sin Name no le deja un Name vacío', () => {
    const fixture = openXml({ rowMembers: ['<TablixMember><Group /></TablixMember>'] });
    const outcome = applied(fixture.ctx, {
      cmd: 'setGroupName',
      id: 'T',
      axis: 'row',
      path: [0],
      name: 'Nuevo',
    });

    expect(undoAll(fixture.ctx, outcome).isRight()).toBe(true);
    expect(adapter.serialize(fixture.doc)).toBe(fixture.xml);
  });
});
