import type { RdlcCommand } from '@rdlc-designer/contracts';
import { describe, expect, it } from 'vitest';
import { applyCommand } from '../../src/domain/document/commands/applyCommand.js';
import type { CommandContext } from '../../src/domain/document/commands/CommandContext.js';
import { DocumentIndex } from '../../src/domain/document/index/DocumentIndex.js';
import { TrueFormatXmlAdapter } from '../../src/infrastructure/rdlc/TrueFormatXmlAdapter.js';
import { undoAll } from './command-test-utils.js';

/**
 * `setSize` / `setLocation` (y los rechazos comunes con `setBounds`) sobre un
 * informe mínimo: items a los que les falta geometría y crecimiento del
 * rectángulo contenedor.
 */

const adapter = new TrueFormatXmlAdapter();

const cm = (value: number): { value: number; unit: 'cm' } => ({ value, unit: 'cm' });

/** Cuerpo 15 × 5 cm. `Libre` no declara geometría (el XSD la admite ausente). */
const XML =
  '<?xml version="1.0" encoding="utf-8"?><Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition">' +
  '<ReportSections><ReportSection><Body><ReportItems>' +
  '<Textbox Name="Libre" />' +
  '<Textbox Name="SinPosicion"><Height>1cm</Height><Width>2cm</Width></Textbox>' +
  '<Textbox Name="SinTamano"><Top>1cm</Top><Left>1cm</Left></Textbox>' +
  '<Textbox Name="Desplazado"><Top>3cm</Top><Left>10cm</Left><Height>1cm</Height><Width>2cm</Width></Textbox>' +
  '<Rectangle Name="Caja"><ReportItems>' +
  '<Textbox Name="Hijo"><Top>0.5cm</Top><Left>0.5cm</Left><Height>1cm</Height><Width>1cm</Width></Textbox>' +
  '</ReportItems><Top>1cm</Top><Left>1cm</Left><Height>3cm</Height><Width>4cm</Width></Rectangle>' +
  '</ReportItems><Height>5cm</Height></Body><Width>15cm</Width></ReportSection></ReportSections></Report>';

function open(): { ctx: CommandContext; doc: ReturnType<TrueFormatXmlAdapter['parse']> } {
  const doc = adapter.parse(XML);
  return { doc, ctx: { root: doc.root, index: DocumentIndex.build(doc.root) } };
}

const textOf = (ctx: CommandContext, id: string, tags: string[]): (string | undefined)[] =>
  tags.map((tag) => ctx.index.get(id)!.child(tag)?.text());

describe('geometría · rechazos', () => {
  const COMMANDS: RdlcCommand[] = [
    { cmd: 'setLocation', id: 'Nadie', top: cm(1), left: cm(1) },
    { cmd: 'setSize', id: 'Nadie', width: cm(1), height: cm(1) },
    { cmd: 'setBounds', id: 'Nadie', top: cm(1), left: cm(1), width: cm(1), height: cm(1) },
  ];

  it.each(COMMANDS)('$cmd sobre un id que no existe se rechaza indicando cuál', (command) => {
    const { ctx, doc } = open();

    const applied = applyCommand(ctx, command);

    expect(applied.isLeft() && applied.value.code).toBe('E_COMMAND_REJECTED');
    expect(applied.isLeft() && applied.value.reason).toBe('itemMissing');
    expect(applied.isLeft() && applied.value.params).toEqual({ id: 'Nadie' });
    expect(adapter.serialize(doc)).toBe(XML);
  });
});

describe('geometría · la unidad del llamante', () => {
  it('si el ajuste no cambia el valor, la longitud se escribe en su unidad', () => {
    const { ctx } = open();
    const inches = (value: number): { value: number; unit: 'in' } => ({ value, unit: 'in' });

    const applied = applyCommand(ctx, {
      cmd: 'setLocation',
      id: 'Desplazado',
      top: inches(1),
      left: inches(2),
    });

    expect(applied.isRight()).toBe(true);
    expect(textOf(ctx, 'Desplazado', ['Top', 'Left'])).toEqual(['1in', '2in']);
  });
});

describe('geometría · items a los que les falta posición o tamaño', () => {
  it('setSize de un item sin Top/Left lo mide desde el origen de su banda', () => {
    const { ctx } = open();

    const applied = applyCommand(ctx, {
      cmd: 'setSize',
      id: 'SinPosicion',
      width: cm(999),
      height: cm(999),
    });

    expect(applied.isRight()).toBe(true);
    expect(textOf(ctx, 'SinPosicion', ['Top', 'Left', 'Width', 'Height'])).toEqual([
      undefined,
      undefined,
      '15cm',
      '5cm',
    ]);
  });

  it('setSize cuenta la posición actual: solo queda el hueco hasta el borde', () => {
    const { ctx } = open();

    const applied = applyCommand(ctx, {
      cmd: 'setSize',
      id: 'Desplazado',
      width: cm(999),
      height: cm(999),
    });

    expect(applied.isRight() && applied.value.applied).toEqual([
      { id: 'Desplazado', values: { width: cm(5), height: cm(2) } },
    ]);
  });

  it('setLocation de un item sin Width/Height puede llegar hasta el borde de su banda', () => {
    const { ctx } = open();

    const applied = applyCommand(ctx, {
      cmd: 'setLocation',
      id: 'SinTamano',
      top: cm(999),
      left: cm(999),
    });

    expect(applied.isRight() && applied.value.applied).toEqual([
      { id: 'SinTamano', values: { top: cm(5), left: cm(15) } },
    ]);
    expect(textOf(ctx, 'SinTamano', ['Top', 'Left'])).toEqual(['5cm', '15cm']);
  });

  // Regresión (antes del arreglo): los inversos de `setSize`/`setLocation` reescriben con ceros las
  // etiquetas que el comando creó en vez de quitarlas (`setSize` deja además el
  // mínimo de 0.05 cm). `setBounds` sí las quita.
  it.each<RdlcCommand>([
    { cmd: 'setSize', id: 'Libre', width: cm(2), height: cm(1) },
    { cmd: 'setLocation', id: 'Libre', top: cm(2), left: cm(1) },
  ])('el undo de $cmd no deja etiquetas que no existían', (command) => {
    const { ctx, doc } = open();
    const applied = applyCommand(ctx, command);
    expect(applied.isRight()).toBe(true);
    if (!applied.isRight()) return;

    expect(undoAll(ctx, applied.value).isRight()).toBe(true);

    expect(adapter.serialize(doc)).toBe(XML);
  });
});

describe('geometría · lo que ya cabe no se convierte', () => {
  it.each<[string, RdlcCommand, string[], string[]]>([
    [
      'setLocation',
      {
        cmd: 'setLocation',
        id: 'Desplazado',
        top: { value: 20, unit: 'mm' },
        left: { value: 1, unit: 'in' },
      },
      ['Top', 'Left'],
      ['20mm', '1in'],
    ],
    [
      'setSize',
      {
        cmd: 'setSize',
        id: 'Desplazado',
        width: { value: 36, unit: 'pt' },
        height: { value: 5, unit: 'mm' },
      },
      ['Width', 'Height'],
      ['36pt', '5mm'],
    ],
  ])('%s conserva la unidad pedida', (_name, command, tags, expected) => {
    const { ctx } = open();

    expect(applyCommand(ctx, command).isRight()).toBe(true);

    expect(textOf(ctx, 'Desplazado', tags)).toEqual(expected);
  });
});

describe('geometría · el rectángulo contenedor', () => {
  it.each<[string, RdlcCommand, Record<string, unknown>, Record<string, unknown>]>([
    [
      'setSize',
      { cmd: 'setSize', id: 'Hijo', width: cm(6), height: cm(1) },
      { width: cm(6), height: cm(1) },
      { width: cm(6.5), height: cm(3) },
    ],
    [
      'setLocation',
      { cmd: 'setLocation', id: 'Hijo', top: cm(4), left: cm(0.5) },
      { top: cm(4), left: cm(0.5) },
      { width: cm(4), height: cm(5) },
    ],
    [
      'setBounds',
      { cmd: 'setBounds', id: 'Hijo', top: cm(4), left: cm(5), width: cm(2), height: cm(1) },
      { top: cm(4), left: cm(5), width: cm(2), height: cm(1) },
      { width: cm(7), height: cm(5) },
    ],
  ])(
    '%s: devuelve hijo y contenedor crecido, y el undo es byte-exacto',
    (_name, command, child, container) => {
      const { ctx, doc } = open();

      const applied = applyCommand(ctx, command);

      expect(applied.isRight()).toBe(true);
      if (!applied.isRight()) return;
      expect(applied.value.applied).toEqual([
        { id: 'Hijo', values: child },
        { id: 'Caja', values: container },
      ]);
      expect(textOf(ctx, 'Caja', ['Width', 'Height'])).toEqual(
        [container['width'], container['height']].map(
          (length) => `${(length as { value: number }).value}cm`,
        ),
      );
      expect(undoAll(ctx, applied.value).isRight()).toBe(true);
      expect(adapter.serialize(doc)).toBe(XML);
    },
  );

  it.each<RdlcCommand>([
    { cmd: 'setSize', id: 'Hijo', width: cm(2), height: cm(2) },
    { cmd: 'setLocation', id: 'Hijo', top: cm(1), left: cm(1) },
    { cmd: 'setBounds', id: 'Hijo', top: cm(1), left: cm(1), width: cm(2), height: cm(1) },
  ])('$cmd dentro del rectángulo solo devuelve el item', (command) => {
    const { ctx } = open();

    const applied = applyCommand(ctx, command);

    expect(applied.isRight() && applied.value.applied?.map((entry) => entry.id)).toEqual(['Hijo']);
    expect(textOf(ctx, 'Caja', ['Width', 'Height'])).toEqual(['4cm', '3cm']);
  });
});
