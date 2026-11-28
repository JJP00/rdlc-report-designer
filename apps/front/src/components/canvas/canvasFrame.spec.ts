import type { ItemDto, ProjectionDto, TablixDto } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import { describe, expect, it, vi } from 'vitest';
import { makeProjection } from '@/lib/bench';
import { paperLayout } from './bands';
import {
  computeSelectedFrame,
  selectionFrameProps,
  tablixChromeHitAt,
  type FramePropsOptions,
  type SelectedFrame,
} from './canvasFrame';
import { PX_PER_CM } from './geometry';

const cm = (value: number) => ({ value, unit: 'cm' as const });
const box = (id: string, left = 1, top = 2, width = 3, height = 4) => ({
  id,
  left: cm(left),
  top: cm(top),
  width: cm(width),
  height: cm(height),
});

const textbox = (id: string): ItemDto => ({ ...box(id), kind: 'textbox', paragraphs: [] });

const tablix = (id: string, headers?: TablixDto['headers']): TablixDto => ({
  ...box(id, 2, 1, 5, 2),
  kind: 'tablix',
  rowHierarchy: [],
  columnHierarchy: [],
  body: {
    columns: [cm(2), cm(3)],
    rows: [
      { height: cm(0.5), cells: [{ content: textbox('inCell') }, { content: null }] },
      { height: cm(0.6), cells: [{ content: null }, { content: null }] },
    ],
  },
  ...(headers ? { headers } : {}),
});

function projectionWith(items: ItemDto[]): ProjectionDto {
  const base = makeProjection(0);
  return {
    ...base,
    page: { ...base.page, body: { width: cm(18), height: cm(20), items } },
  };
}

const frameOf = (items: ItemDto[], id: string | null) => {
  const projection = projectionWith(items);
  return computeSelectedFrame(projection, paperLayout(projection), id);
};

describe('computeSelectedFrame', () => {
  it('sin selección o con un id que no existe no hay marco', () => {
    expect(frameOf([textbox('a')], null)).toBeUndefined();
    expect(frameOf([textbox('a')], 'missing')).toBeUndefined();
  });

  it('un hijo directo queda limitado por la banda', () => {
    expect(frameOf([textbox('a')], 'a')).toStrictEqual({
      box: { top: 2, left: 1, width: 3, height: 4 },
      bounds: { width: 18, height: 20 },
    });
  });

  it('un hijo de rectángulo queda limitado por el rectángulo', () => {
    const rectangle: ItemDto = {
      ...box('r', 0, 0, 7, 6),
      kind: 'rectangle',
      children: [textbox('child')],
    };
    expect(frameOf([rectangle], 'child')?.bounds).toEqual({ width: 7, height: 6 });
  });

  it('el contenido de una celda no es redimensionable', () => {
    expect(frameOf([tablix('t')], 'inCell')).toStrictEqual({});
  });

  it('un item desconocido tiene límites pero no caja', () => {
    const unknown: ItemDto = { ...box('u'), kind: 'unknown', tagName: 'Chart', path: '/u' };
    expect(frameOf([unknown], 'u')).toStrictEqual({ bounds: { width: 18, height: 20 } });
  });

  it('un Tablix mide su rejilla, no la caja declarada', () => {
    expect(frameOf([tablix('t')], 't')).toStrictEqual({
      box: { top: 1, left: 2, width: 5, height: 1.1 },
      bounds: { width: 18, height: 20 },
      grid: {
        columns: [cm(2), cm(3)],
        rows: [cm(0.5), cm(0.6)],
        rowCount: 2,
        columnCount: 2,
        offset: { x: 0, y: 0 },
      },
    });
  });

  it('las cabeceras de grupo desplazan la rejilla (px de papel)', () => {
    const headers: TablixDto['headers'] = {
      offset: { top: cm(0.5), left: cm(1.5) },
      rows: [{ size: cm(1.5), cells: [] }],
      columns: [{ size: cm(0.5), cells: [] }],
      corner: [],
    };
    const offset = frameOf([tablix('t', headers)], 't')?.grid?.offset;
    expect(offset?.x).toBeCloseTo(1.5 * PX_PER_CM);
    expect(offset?.y).toBeCloseTo(0.5 * PX_PER_CM);
  });
});

describe('tablixChromeHitAt', () => {
  const table = tablix('t');
  const projection = projectionWith([textbox('a'), table]);
  const frame = frameOf([textbox('a'), table], 't')!;
  const stage = {
    container: () => ({ getBoundingClientRect: () => ({ left: 10, top: 20 }) }),
    x: () => 5,
    y: () => 6,
  } as unknown as Konva.Stage;
  const rect = { x: 100, y: 100, width: 200, height: 80 };
  /** Evento sobre el punto (px de papel) con zoom 2. */
  const at = (x: number, y: number) => ({ clientX: 10 + 5 + x * 2, clientY: 20 + 6 + y * 2 });

  const hit = (overrides: Partial<Parameters<typeof tablixChromeHitAt>[0]> = {}) =>
    tablixChromeHitAt({
      stage,
      projection,
      zoom: 2,
      frameId: 't',
      rect,
      selectedFrame: frame,
      // Banda de cabeceras de columna: encima del marco.
      event: at(150, 95),
      ...overrides,
    });

  it('en el chrome manda la tabla, con su scope e índice', () => {
    expect(hit()).toEqual({
      item: table,
      scope: { kind: 'body' },
      index: 2,
      point: { x: 2, y: 1 },
    });
  });

  it('dentro de la tabla no hay hit de chrome', () => {
    expect(hit({ event: at(200, 140) })).toBeUndefined();
  });

  it.each<[string, Partial<Parameters<typeof tablixChromeHitAt>[0]>]>([
    ['sin stage', { stage: null }],
    ['sin marco', { frameId: null }],
    ['si lo enmarcado no es un Tablix', { frameId: 'a' }],
    ['sin rectángulo medido', { rect: null }],
    ['sin rejilla', { selectedFrame: {} }],
    ['sin marco calculado', { selectedFrame: undefined }],
  ])('%s no hay hit', (_, overrides) => {
    expect(hit(overrides)).toBeUndefined();
  });
});

describe('selectionFrameProps', () => {
  const rect = { x: 1, y: 2, width: 3, height: 4 };
  const grid: SelectedFrame['grid'] = {
    columns: [cm(2), cm(3)],
    rows: [cm(1), cm(1), cm(1)],
    rowCount: 3,
    columnCount: 2,
    offset: { x: 7, y: 8 },
  };
  const options = (overrides: Partial<FramePropsOptions> = {}): FramePropsOptions => ({
    rect,
    zoom: 1.5,
    frameId: 't',
    selectedId: 't',
    selectedFrame: undefined,
    selection: null,
    ...overrides,
  });

  it('sin marco calculado solo pinta el rectángulo medido', () => {
    expect(selectionFrameProps(options())).toStrictEqual({ rect, zoom: 1.5, showHandles: true });
  });

  it('sin item seleccionado no hay tiradores ni redimensionado', () => {
    const props = selectionFrameProps(options({ selectedId: null, onResizeItem: vi.fn() }));
    expect(props.showHandles).toBe(false);
    expect(props.onResize).toBeUndefined();
  });

  it('pasa caja y límites', () => {
    const selectedFrame = {
      box: { top: 1, left: 1, width: 1, height: 1 },
      bounds: { width: 9, height: 9 },
    };
    expect(selectionFrameProps(options({ selectedFrame }))).toMatchObject(selectedFrame);
  });

  it('al redimensionar el item convierte la caja a longitudes en cm', () => {
    const onResizeItem = vi.fn();
    selectionFrameProps(options({ onResizeItem })).onResize!({
      top: 1.000049,
      left: 2,
      width: 3,
      height: 4,
    });
    expect(onResizeItem).toHaveBeenCalledWith('t', {
      top: cm(1),
      left: cm(2),
      width: cm(3),
      height: cm(4),
    });
  });

  it('con rejilla reenvía separadores y cabeceras al Tablix enmarcado', () => {
    const onResizeColumn = vi.fn();
    const onResizeRow = vi.fn();
    const onSelectCell = vi.fn();
    const selection = { id: 't', row: 0, col: 0 };
    const props = selectionFrameProps(
      options({
        selectedFrame: { grid },
        selection,
        onResizeColumn,
        onResizeRow,
        onSelectCell,
      }),
    );

    expect(props.grid).toStrictEqual({
      columns: grid!.columns,
      rows: grid!.rows,
      offset: grid!.offset,
    });
    expect(props.selection).toBe(selection);
    props.onResizeColumn!(1, cm(4));
    expect(onResizeColumn).toHaveBeenCalledWith('t', 1, cm(4));
    props.onResizeRow!(2, cm(5));
    expect(onResizeRow).toHaveBeenCalledWith('t', 2, cm(5));
    props.onSelectColumn!(1, true, false);
    expect(onSelectCell).toHaveBeenLastCalledWith(
      { id: 't', row: 0, col: 1, endRow: 2, endCol: 1 },
      true,
      false,
    );
    props.onSelectRow!(2, false, true);
    expect(onSelectCell).toHaveBeenLastCalledWith(
      { id: 't', row: 2, col: 0, endRow: 2, endCol: 1 },
      false,
      true,
    );
  });

  it('sin manejadores no ofrece redimensionar ni seleccionar la rejilla', () => {
    const props = selectionFrameProps(options({ selectedFrame: { grid } }));
    for (const key of [
      'onResizeColumn',
      'onResizeRow',
      'onSelectColumn',
      'onSelectRow',
      'selection',
    ]) {
      expect(props).not.toHaveProperty(key);
    }
  });

  it('sin id enmarcado no hay rejilla', () => {
    const props = selectionFrameProps(options({ frameId: null, selectedFrame: { grid } }));
    expect(props.grid).toBeUndefined();
  });

  describe('multiselección', () => {
    const member = { left: 1, top: 2, width: 2, height: 1 };
    const group: NonNullable<FramePropsOptions['group']> = {
      box: { left: 1, top: 2, width: 4, height: 2 },
      members: [{ id: 'a', box: member, frame: member }],
    };

    it('el marco envuelve el bloque en px de papel', () => {
      const props = selectionFrameProps(options({ group, onResizeMany: vi.fn() }));
      expect(props.rect).toEqual({
        x: PX_PER_CM,
        y: 2 * PX_PER_CM,
        width: 4 * PX_PER_CM,
        height: 2 * PX_PER_CM,
      });
      expect(props).toMatchObject({ box: group.box, showHandles: true, zoom: 1.5 });
      expect(props.grid).toBeUndefined();
    });

    it('al redimensionar envía un solo lote', () => {
      const onResizeMany = vi.fn();
      selectionFrameProps(options({ group, onResizeMany })).onResize!({
        ...group.box,
        width: 8,
      });
      expect(onResizeMany).toHaveBeenCalledOnce();
      expect(onResizeMany.mock.calls[0]![0].length).toBeGreaterThan(0);
    });

    it('sin cambios no envía nada', () => {
      const onResizeMany = vi.fn();
      selectionFrameProps(options({ group: { ...group, members: [] }, onResizeMany })).onResize!(
        group.box,
      );
      expect(onResizeMany).not.toHaveBeenCalled();
    });

    it('sin `onResizeMany` se trata como selección simple', () => {
      expect(selectionFrameProps(options({ group })).rect).toBe(rect);
    });
  });
});
