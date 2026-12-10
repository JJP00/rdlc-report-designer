import type {
  ProjectionDto,
  BatchableCommand,
  ItemDto,
  Length,
  NewItemSpec,
  ParagraphDto,
  RdlcCommand,
  ScopeRef,
  StylePatch,
  TablixFilterDto,
  TextboxDto,
  TextRunDto,
} from '@rdlc-designer/contracts';
import { useT, useTranslator } from '@rdlc-designer/i18n/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { insertDestinationLabel } from '@/hooks/canvasA11y';
import { movingIds, topLevelIds } from '@/lib/align';
import { apiErrorMessage } from '@/lib/errors';
import type { CanvasHit } from '@/lib/hit';
import { insertSpecAt } from '@/lib/insert';
import {
  cm,
  findItem,
  findParentItemId,
  findSiblings,
  isCellContent,
  patchItem,
  toCm,
} from '@/lib/projection';
import {
  hitSelectionCell,
  isCellInRange,
  isCellSelected,
  cellSelectionOfContents,
  pasteAnchorCell,
  selectionCopyCells,
  type SelectedCell,
} from '@/lib/tablix';
import { createProjectionPreview, type ItemPreviewBuilder } from '@/lib/scrubPreview';
import { optimisticStylePatch } from '@/lib/stylePatch';
import type { TabUiPatch } from '@/lib/workspace';
import type { WorkspaceCore } from './useWorkspace';

export const NUDGE_PT_CM = 2.54 / 72;
const NUDGE_BURST_MS = 400;

export interface ImageOptionsPatch {
  source?: 'External' | 'Embedded' | 'Database' | null;
  value?: string | null;
  mimeType?: string | null;
  sizing?: string | null;
}

export interface ItemEditing {
  selectedId: string | null;
  selectedIds: string[];
  selectedItems: ItemDto[];
  movableIds: string[];
  selectedIsCellContent: boolean;
  selectedItem: ItemDto | undefined;
  setSelectedId: (id: string | null) => void;
  setSelectedIds: (ids: string[]) => void;
  toggleItemSelection: (id: string) => void;
  selectedCell: SelectedCell | null;
  setSelectedCell: (cell: SelectedCell | null) => void;
  selectCell: (cell: SelectedCell, extend?: boolean, toggle?: boolean) => void;
  selectCellForContext: (cell: SelectedCell) => void;
  menuHit: CanvasHit | null;
  showContextMenu: (hit: CanvasHit | null) => void;
  selectAndReveal: (id: string) => void;
  selectParent: () => void;
  reveal: { id: string; nonce: number } | null;

  flushNudge: () => void;
  nudge: (dxCm: number, dyCm: number) => void;
  moveTo: (id: string, top: Length, left: Length) => void;
  moveMany: (moves: { id: string; top: Length; left: Length }[]) => void;
  moveItemToScope: (id: string, scope: ScopeRef, index: number, top: Length, left: Length) => void;
  setItemLocation: (top: Length, left: Length) => void;
  setItemSize: (width: Length, height: Length) => void;
  resizeItem: (
    id: string,
    box: { top: Length; left: Length; width: Length; height: Length },
  ) => void;
  resizeMany: (commands: BatchableCommand[]) => void;
  resizeColumn: (id: string, column: number, width: Length) => void;
  resizeRow: (id: string, row: number, height: Length) => void;
  addRow: (id: string, row: number, where?: 'above' | 'below') => void;
  deleteRow: (id: string, row: number) => void;
  addColumn: (id: string, column: number, where?: 'left' | 'right') => void;
  deleteColumn: (id: string, column: number) => void;
  deleteRows: (id: string, rows: number[]) => void;
  deleteColumns: (id: string, columns: number[]) => void;
  mergeCells: (id: string, row: number, col: number, rowSpan: number, colSpan: number) => void;
  unmergeCells: (id: string, row: number, col: number) => void;
  setItemStyle: (patch: StylePatch) => void;
  previewItems: (build: ItemPreviewBuilder | null) => void;
  batchEdit: (commands: BatchableCommand[]) => void;
  zOrder: (direction: 'front' | 'back') => void;
  setItemOptions: (options: {
    canGrow?: boolean;
    keepTogether?: boolean;
    repeatColumnHeaders?: boolean;
    repeatRowHeaders?: boolean;
    noRowsMessage?: string;
  }) => void;
  setItemPageBreak: (breakLocation: 'None' | 'Start' | 'End' | 'Between') => void;
  setItemName: (name: string) => void;
  setVisibility: (hidden: boolean | string | null) => void;
  setMemberVisibility: (
    tablixId: string,
    axis: 'row' | 'column',
    path: number[],
    hidden: boolean | string | null,
  ) => void;
  applyGroupProperties: (commands: RdlcCommand[]) => void;
  addRowToGroup: (tablixId: string, row: number, groupPath: number[]) => void;
  addColumnToGroup: (tablixId: string, column: number, groupPath: number[]) => void;
  addRowOutsideGroup: (tablixId: string, row: number, where: 'above' | 'below') => void;
  addRowInsideGroup: (tablixId: string, row: number, where: 'above' | 'below') => void;
  addTotalRow: (tablixId: string, row: number, where: 'above' | 'below') => void;
  addRowGroup: (tablixId: string, row: number, expression: string) => void;
  addColumnGroup: (tablixId: string, column: number, expression: string) => void;
  deleteRowGroup: (tablixId: string, axis: 'row' | 'column', path: number[]) => void;
  setTablixFilters: (tablixId: string, filters: TablixFilterDto[]) => void;
  setImageOptions: (patch: ImageOptionsPatch) => void;
  setRunText: (p: number, r: number, value: string) => void;
  setRunLabel: (p: number, r: number, label: string | null) => void;
  setParagraphs: (id: string, paragraphs: ParagraphDto[]) => void;

  insertItem: (kind: NewItemSpec['kind']) => void;
  insertAt: (kind: NewItemSpec['kind'], hit: CanvasHit) => void;
  duplicateSelected: () => void;
  deleteSelected: () => void;

  copySelected: () => void;
  cutSelected: () => void;
  pasteAt: (scope: ScopeRef, index: number) => void;
  pasteCells: () => boolean;
  hasClipboard: boolean;

  setPageSize: (width: Length, height: Length) => void;
  setPageMargins: (margins: { top: Length; bottom: Length; left: Length; right: Length }) => void;
  setRegionHeight: (region: 'pageHeader' | 'pageFooter' | 'body', height: Length) => void;
  setSectionWidth: (width: Length) => void;
  setHeaderFooterOptions: (
    region: 'pageHeader' | 'pageFooter',
    options: { printOnFirstPage?: boolean; printOnLastPage?: boolean },
  ) => void;
  setRegionPresent: (region: 'pageHeader' | 'pageFooter', present: boolean) => void;
  setReportCode: (code: string) => void;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function withLabel(run: TextRunDto, label: string | null): TextRunDto {
  const next: TextRunDto = { ...run };
  if (label === null || label === '') delete next.label;
  else next.label = label;
  return next;
}

export function useItemEditing(core: WorkspaceCore): ItemEditing {
  const t = useT();
  const translator = useTranslator();
  const {
    doc,
    sendCommand: sendToSession,
    updateProjection: patchProjection,
    setStatus,
    setError,
    ui: tabUi,
    updateTabUi,
    hasClipboard: tabHasClipboard,
    markClipboard,
  } = core;

  const sessionId = doc?.sessionId ?? null;

  const sendCommand = useCallback(
    (command: RdlcCommand, target: string | undefined = sessionId ?? undefined) =>
      sendToSession(command, target),
    [sendToSession, sessionId],
  );
  const updateProjection = useCallback(
    (patch: (projection: ProjectionDto) => ProjectionDto): void => {
      if (sessionId !== null) patchProjection(patch, sessionId);
    },
    [patchProjection, sessionId],
  );

  const selectedIdsState = tabUi.selectedIds;
  const selectedCellState = tabUi.selectedCell;

  const writeTabUi = useCallback(
    (patch: TabUiPatch): void => {
      if (sessionId === null) return;
      updateTabUi(sessionId, patch);
    },
    [sessionId, updateTabUi],
  );

  const [revealState, setReveal] = useState<{
    id: string;
    nonce: number;
    sessionId: string;
  } | null>(null);

  const setSelectedId = useCallback(
    (id: string | null): void => {
      writeTabUi({ selectedId: id, selectedIds: id ? [id] : [], selectedCell: null });
    },
    [writeTabUi],
  );

  const setSelectedIds = useCallback(
    (ids: string[]): void => {
      writeTabUi({
        selectedId: ids[ids.length - 1] ?? null,
        selectedIds: ids,
        selectedCell: null,
      });
    },
    [writeTabUi],
  );

  const toggleItemSelection = useCallback(
    (id: string): void => {
      writeTabUi((ui) => {
        const next = ui.selectedIds.includes(id)
          ? ui.selectedIds.filter((candidate) => candidate !== id)
          : [...ui.selectedIds, id];
        return {
          selectedId: next[next.length - 1] ?? null,
          selectedIds: next,
          selectedCell: null,
        };
      });
    },
    [writeTabUi],
  );

  const setSelectedCell = useCallback(
    (cell: SelectedCell | null): void => {
      writeTabUi({ selectedId: null, selectedIds: [], selectedCell: cell });
    },
    [writeTabUi],
  );

  const selectCell = useCallback(
    (cell: SelectedCell, extend = false, toggle = false): void => {
      writeTabUi((ui) => {
        const current = ui.selectedCell;
        const clearItems = { selectedId: null, selectedIds: [] as string[] };
        if (!current || current.id !== cell.id) {
          return {
            ...clearItems,
            selectedCell: {
              id: cell.id,
              row: cell.row,
              col: cell.col,
              ...(cell.endRow !== undefined ? { endRow: cell.endRow } : {}),
              ...(cell.endCol !== undefined ? { endCol: cell.endCol } : {}),
            },
          };
        }

        if (toggle) {
          const extras = current.extra ?? [];
          const isExtra = extras.some((entry) => entry.row === cell.row && entry.col === cell.col);
          if (isExtra) {
            const next = extras.filter((entry) => entry.row !== cell.row || entry.col !== cell.col);
            return {
              ...clearItems,
              selectedCell:
                next.length > 0 ? { ...current, extra: next } : { ...current, extra: [] },
            };
          }
          if (isCellInRange(cell, current)) return {};
          return {
            ...clearItems,
            selectedCell: { ...current, extra: [...extras, { row: cell.row, col: cell.col }] },
          };
        }

        if (extend) {
          return {
            ...clearItems,
            selectedCell: {
              ...current,
              endRow: cell.endRow ?? cell.row,
              endCol: cell.endCol ?? cell.col,
            },
          };
        }

        return {
          ...clearItems,
          selectedCell: {
            id: cell.id,
            row: cell.row,
            col: cell.col,
            ...(cell.endRow !== undefined ? { endRow: cell.endRow } : {}),
            ...(cell.endCol !== undefined ? { endCol: cell.endCol } : {}),
          },
        };
      });
    },
    [writeTabUi],
  );

  const selectCellForContext = useCallback(
    (cell: SelectedCell): void => {
      writeTabUi((ui) => {
        const current = ui.selectedCell;
        if (current && current.id === cell.id && isCellSelected(cell, current)) return {};
        return {
          selectedId: null,
          selectedIds: [],
          selectedCell: { id: cell.id, row: cell.row, col: cell.col },
        };
      });
    },
    [writeTabUi],
  );

  const selectedIds = useMemo(
    () => (doc ? selectedIdsState.filter((id) => findItem(doc.projection, id) !== undefined) : []),
    [doc, selectedIdsState],
  );
  const selectedId = selectedIds.length > 0 ? (selectedIds[selectedIds.length - 1] ?? null) : null;
  const selectedItem = useMemo(
    () => (doc && selectedId ? findItem(doc.projection, selectedId) : undefined),
    [doc, selectedId],
  );
  const selectedIsCellContent = useMemo(
    () => (doc && selectedItem ? isCellContent(doc.projection, selectedItem.id) : false),
    [doc, selectedItem],
  );

  const selectedItems = useMemo(() => {
    if (!doc) return [];
    return selectedIds.flatMap((id) => {
      const item = findItem(doc.projection, id);
      return item ? [item] : [];
    });
  }, [doc, selectedIds]);
  const movableIds = useMemo(
    () => (doc ? selectedIds.filter((id) => !isCellContent(doc.projection, id)) : []),
    [doc, selectedIds],
  );

  const selectedCell = useMemo(() => {
    if (!doc || !selectedCellState) return null;
    const tablix = findItem(doc.projection, selectedCellState.id);
    if (tablix?.kind !== 'tablix') return null;

    const rows = tablix.body.rows.length;
    const columns = tablix.body.columns.length;
    const inGrid = (row: number, col: number): boolean =>
      row >= 0 && row < rows && col >= 0 && col < columns;
    const endRow = selectedCellState.endRow ?? selectedCellState.row;
    const endCol = selectedCellState.endCol ?? selectedCellState.col;
    if (!inGrid(selectedCellState.row, selectedCellState.col)) return null;
    if (!inGrid(endRow, endCol)) return null;
    if ((selectedCellState.extra ?? []).some((entry) => !inGrid(entry.row, entry.col))) return null;
    return selectedCellState;
  }, [doc, selectedCellState]);

  const contentCells = useMemo(
    () => (doc && !selectedCell ? cellSelectionOfContents(doc.projection, selectedIds) : null),
    [doc, selectedCell, selectedIds],
  );
  const cellSelection = selectedCell ?? contentCells;

  const [menuHit, setMenuHit] = useState<CanvasHit | null>(null);

  const showContextMenu = useCallback(
    (hit: CanvasHit | null): void => {
      setMenuHit(hit);
      if (!hit) return;
      if (hitSelectionCell(hit.cells, selectedCell)) return;
      if (hit.item) {
        setSelectedId(hit.item.id);
        return;
      }
      if (hit.scope.kind === 'tablixCell') {
        selectCellForContext({
          id: hit.scope.id,
          row: hit.scope.row,
          col: hit.scope.col,
        });
        return;
      }
      setSelectedId(null);
    },
    [selectCellForContext, selectedCell, setSelectedId],
  );

  interface PendingMove {
    key: string;
    members: { id: string; topCm: number; leftCm: number }[];
    sessionId: string;
    timer: number;
    frame: number;
  }

  const pendingMove = useRef<PendingMove | null>(null);

  const commitNudge = useCallback((): void => {
    const pending = pendingMove.current;
    if (!pending || pending.frame === 0) return;
    window.cancelAnimationFrame(pending.frame);
    pending.frame = 0;
    if (!doc || doc.sessionId !== pending.sessionId) return;
    const members = pending.members;
    updateProjection((projection) => {
      let next = projection;
      for (const member of members) {
        next = patchItem(next, member.id, { top: cm(member.topCm), left: cm(member.leftCm) });
      }
      return next;
    });
  }, [doc, updateProjection]);

  const commitRef = useRef(commitNudge);
  useEffect(() => {
    commitRef.current = commitNudge;
  }, [commitNudge]);

  const flushNudge = useCallback((): void => {
    commitRef.current();
    const pending = pendingMove.current;
    if (!pending) return;
    pendingMove.current = null;
    window.clearTimeout(pending.timer);
    const commands = pending.members.map((member) => ({
      cmd: 'setLocation' as const,
      id: member.id,
      top: cm(member.topCm),
      left: cm(member.leftCm),
    }));
    void sendCommand(
      commands.length === 1 ? commands[0]! : { cmd: 'batch', commands },
      pending.sessionId,
    );
  }, [sendCommand]);

  const flushRef = useRef(flushNudge);
  useEffect(() => {
    flushRef.current = flushNudge;
  }, [flushNudge]);

  useEffect(() => () => flushRef.current(), [selectedId]);

  const nudge = useCallback(
    (dxCm: number, dyCm: number): void => {
      if (!doc) return;
      const movers = new Set(movingIds(doc.projection, selectedIds));
      const group =
        selectedIds.length > 1
          ? selectedItems.filter((item) => movers.has(item.id))
          : selectedItem
            ? [selectedItem]
            : [];
      if (group.length === 0) return;

      if (selectedIds.length <= 1 && isCellContent(doc.projection, group[0]!.id)) {
        setStatus(t('app.status.cellLocked'));
        return;
      }

      const key = group.map((item) => item.id).join('|');
      const sessionId = doc.sessionId;
      const current = pendingMove.current;
      if (current && (current.key !== key || current.sessionId !== sessionId)) {
        flushRef.current();
      }
      const previous = pendingMove.current;
      const pending: PendingMove =
        previous && previous.key === key && previous.sessionId === sessionId
          ? previous
          : {
              key,
              sessionId,
              members: group.map((item) => ({
                id: item.id,
                topCm: toCm(item.top),
                leftCm: toCm(item.left),
              })),
              timer: 0,
              frame: 0,
            };

      const nextMembers = pending.members.map((member) => ({
        id: member.id,
        topCm: Math.max(0, member.topCm + dyCm),
        leftCm: Math.max(0, member.leftCm + dxCm),
      }));
      if (
        nextMembers.every(
          (member, index) =>
            round4(member.topCm) === round4(pending.members[index]!.topCm) &&
            round4(member.leftCm) === round4(pending.members[index]!.leftCm),
        )
      ) {
        return;
      }
      pending.members = nextMembers;
      window.clearTimeout(pending.timer);
      pending.timer = window.setTimeout(() => flushRef.current(), NUDGE_BURST_MS);
      pendingMove.current = pending;

      if (pending.frame === 0) {
        pending.frame = window.requestAnimationFrame(() => commitRef.current());
      }
    },
    [doc, selectedIds, selectedItem, selectedItems, setStatus, t],
  );

  const moveTo = useCallback(
    (id: string, top: Length, left: Length): void => {
      if (doc && isCellContent(doc.projection, id)) {
        setStatus(t('app.status.cellLocked'));
        return;
      }
      updateProjection((projection) => patchItem(projection, id, { top, left }));
      void sendCommand({ cmd: 'setLocation', id, top, left });
    },
    [doc, sendCommand, setStatus, t, updateProjection],
  );

  const moveMany = useCallback(
    (moves: { id: string; top: Length; left: Length }[]): void => {
      const movable = doc ? moves.filter((move) => !isCellContent(doc.projection, move.id)) : [];
      if (movable.length === 0) return;
      updateProjection((projection) => {
        let next = projection;
        for (const move of movable) {
          next = patchItem(next, move.id, { top: move.top, left: move.left });
        }
        return next;
      });
      void sendCommand({
        cmd: 'batch',
        commands: movable.map((move) => ({
          cmd: 'setLocation' as const,
          id: move.id,
          top: move.top,
          left: move.left,
        })),
      });
    },
    [doc, sendCommand, updateProjection],
  );

  const moveItemToScope = useCallback(
    (id: string, scope: ScopeRef, index: number, top: Length, left: Length): void => {
      void sendCommand({ cmd: 'moveItem', id, toScope: scope, toIndex: index, top, left });
    },
    [sendCommand],
  );

  const setItemLocation = useCallback(
    (top: Length, left: Length): void => {
      if (!selectedItem) return;
      moveTo(selectedItem.id, top, left);
    },
    [moveTo, selectedItem],
  );

  const setItemSize = useCallback(
    (width: Length, height: Length): void => {
      if (!selectedItem) return;
      const id = selectedItem.id;
      updateProjection((projection) => patchItem(projection, id, { width, height }));
      void sendCommand({ cmd: 'setSize', id, width, height });
    },
    [selectedItem, sendCommand, updateProjection],
  );

  const resizeItem = useCallback(
    (id: string, box: { top: Length; left: Length; width: Length; height: Length }): void => {
      const item = doc ? findItem(doc.projection, id) : undefined;
      if (item?.kind === 'tablix') {
        void sendCommand({ cmd: 'resizeTable', id, ...box });
        return;
      }

      updateProjection((projection) => patchItem(projection, id, box));
      void sendCommand({ cmd: 'setBounds', id, ...box });
    },
    [doc, sendCommand, updateProjection],
  );

  const resizeMany = useCallback(
    (commands: BatchableCommand[]): void => {
      if (commands.length === 0) return;
      updateProjection((projection) => {
        let next = projection;
        for (const command of commands) {
          if (command.cmd !== 'setBounds') continue;
          next = patchItem(next, command.id, {
            top: command.top,
            left: command.left,
            width: command.width,
            height: command.height,
          });
        }
        return next;
      });
      void sendCommand({ cmd: 'batch', commands });
    },
    [sendCommand, updateProjection],
  );

  const batchEdit = useCallback(
    (commands: BatchableCommand[]): void => {
      if (commands.length === 0) return;
      void sendCommand({ cmd: 'batch', commands });
    },
    [sendCommand],
  );

  const setItemStyle = useCallback(
    (patch: StylePatch): void => {
      if (selectedIds.length > 1) {
        updateProjection((projection) => {
          let next = projection;
          for (const id of selectedIds) {
            const item = findItem(next, id);
            if (!item) continue;
            next = patchItem(next, id, optimisticStylePatch(item, patch));
          }
          return next;
        });
        batchEdit(selectedIds.map((id) => ({ cmd: 'setStyle' as const, id, style: patch })));
        return;
      }

      if (!selectedItem) return;
      const id = selectedItem.id;

      updateProjection((projection) =>
        patchItem(projection, id, optimisticStylePatch(selectedItem, patch)),
      );
      void sendCommand({ cmd: 'setStyle', id, style: patch });
    },
    [batchEdit, selectedIds, selectedItem, sendCommand, updateProjection],
  );

  const preview = useMemo(() => createProjectionPreview(), []);
  const previewItems = useCallback(
    (build: ItemPreviewBuilder | null): void => {
      updateProjection((projection) =>
        build === null ? preview.revert(projection) : preview.apply(projection, build),
      );
    },
    [preview, updateProjection],
  );

  const zOrder = useCallback(
    (direction: 'front' | 'back'): void => {
      if (!doc || !selectedItem) return;
      const siblings = findSiblings(doc.projection, selectedItem.id);
      const others = siblings?.filter((item) => item.id !== selectedItem.id);
      if (!others || others.length === 0) return;

      const effective = (item: ItemDto): number => item.zIndex ?? 0;
      const min = Math.min(...others.map(effective));
      const max = Math.max(...others.map(effective));
      const zIndex = direction === 'front' ? max + 1 : min > 0 ? min - 1 : -1;
      void sendCommand({ cmd: 'setZIndex', id: selectedItem.id, zIndex });
    },
    [doc, selectedItem, sendCommand],
  );

  const setItemOptions = useCallback(
    (options: {
      canGrow?: boolean;
      keepTogether?: boolean;
      repeatColumnHeaders?: boolean;
      repeatRowHeaders?: boolean;
      noRowsMessage?: string;
    }): void => {
      if (
        !selectedItem ||
        (selectedItem.kind !== 'textbox' &&
          selectedItem.kind !== 'rectangle' &&
          selectedItem.kind !== 'tablix')
      ) {
        return;
      }
      void sendCommand({ cmd: 'setItemOptions', id: selectedItem.id, ...options });
    },
    [selectedItem, sendCommand],
  );

  const setItemPageBreak = useCallback(
    (breakLocation: 'None' | 'Start' | 'End' | 'Between'): void => {
      if (!selectedItem) return;
      const id = selectedItem.id;
      updateProjection((projection) =>
        patchItem(projection, id, {
          pageBreak: breakLocation === 'None' ? undefined : breakLocation,
        }),
      );
      void sendCommand({ cmd: 'setItemPageBreak', id, breakLocation });
    },
    [selectedItem, sendCommand, updateProjection],
  );

  const setItemName = useCallback(
    (name: string): void => {
      if (!selectedItem) return;
      const id = selectedItem.id;

      void sendCommand({ cmd: 'setName', id, name }).then((result) => {
        if (result?.ok) setSelectedId(name);
      });
    },
    [selectedItem, sendCommand, setSelectedId],
  );

  const setMemberVisibility = useCallback(
    (
      tablixId: string,
      axis: 'row' | 'column',
      path: number[],
      hidden: boolean | string | null,
    ): void => {
      void sendCommand({ cmd: 'setMemberVisibility', id: tablixId, axis, path, hidden });
    },
    [sendCommand],
  );

  const applyGroupProperties = useCallback(
    (commands: RdlcCommand[]): void => {
      for (const command of commands) void sendCommand(command);
    },
    [sendCommand],
  );

  const addRowGroup = useCallback(
    (tablixId: string, row: number, expression: string): void => {
      void sendCommand({ cmd: 'addRowGroup', id: tablixId, row, expression });
    },
    [sendCommand],
  );

  const addColumnGroup = useCallback(
    (tablixId: string, column: number, expression: string): void => {
      void sendCommand({ cmd: 'addColumnGroup', id: tablixId, column, expression });
    },
    [sendCommand],
  );

  const addRowToGroup = useCallback(
    (tablixId: string, row: number, groupPath: number[]): void => {
      void sendCommand({ cmd: 'addRowToGroup', id: tablixId, row, groupPath });
    },
    [sendCommand],
  );

  const addColumnToGroup = useCallback(
    (tablixId: string, column: number, groupPath: number[]): void => {
      void sendCommand({ cmd: 'addColumnToGroup', id: tablixId, column, groupPath });
    },
    [sendCommand],
  );

  const addRowOutsideGroup = useCallback(
    (tablixId: string, row: number, where: 'above' | 'below'): void => {
      void sendCommand({ cmd: 'addRowOutsideGroup', id: tablixId, row, where });
    },
    [sendCommand],
  );

  const addRowInsideGroup = useCallback(
    (tablixId: string, row: number, where: 'above' | 'below'): void => {
      void sendCommand({ cmd: 'addRowInsideGroup', id: tablixId, row, where });
    },
    [sendCommand],
  );

  const addTotalRow = useCallback(
    (tablixId: string, row: number, where: 'above' | 'below'): void => {
      void sendCommand({ cmd: 'addTotalRow', id: tablixId, row, where });
    },
    [sendCommand],
  );

  const deleteRowGroup = useCallback(
    (tablixId: string, axis: 'row' | 'column', path: number[]): void => {
      void sendCommand({ cmd: 'deleteRowGroup', id: tablixId, axis, path });
    },
    [sendCommand],
  );

  const setTablixFilters = useCallback(
    (tablixId: string, filters: TablixFilterDto[]): void => {
      void sendCommand({ cmd: 'setTablixFilters', id: tablixId, filters });
    },
    [sendCommand],
  );

  const setVisibility = useCallback(
    (hidden: boolean | string | null): void => {
      if (!selectedItem) return;
      const id = selectedItem.id;

      updateProjection((projection) =>
        patchItem(projection, id, hidden === null ? { hidden: undefined } : { hidden }),
      );
      void sendCommand({ cmd: 'setVisibility', id, hidden });
    },
    [selectedItem, sendCommand, updateProjection],
  );

  const setImageOptions = useCallback(
    (patch: ImageOptionsPatch): void => {
      if (!selectedItem || selectedItem.kind !== 'image') return;
      const id = selectedItem.id;

      const next: Record<string, unknown> = { ...selectedItem };
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) delete next[key];
        else if (value !== undefined) next[key] = value;
      }

      updateProjection((projection) => patchItem(projection, id, next));
      void sendCommand({ cmd: 'setImageOptions', id, ...patch });
    },
    [selectedItem, sendCommand, updateProjection],
  );

  const setRunText = useCallback(
    (p: number, r: number, value: string): void => {
      if (!selectedItem || selectedItem.kind !== 'textbox') return;
      const updated: TextboxDto = {
        ...selectedItem,
        paragraphs: selectedItem.paragraphs.map((paragraph, paragraphIndex) =>
          paragraphIndex === p
            ? {
                ...paragraph,
                runs: paragraph.runs.map((run, runIndex) =>
                  runIndex === r ? { ...run, value } : run,
                ),
              }
            : paragraph,
        ),
      };
      updateProjection((projection) => patchItem(projection, selectedItem.id, updated));
      void sendCommand({ cmd: 'setText', id: selectedItem.id, p, r, value });
    },
    [selectedItem, sendCommand, updateProjection],
  );

  const setRunLabel = useCallback(
    (p: number, r: number, label: string | null): void => {
      if (!selectedItem || selectedItem.kind !== 'textbox') return;
      const paragraphs = selectedItem.paragraphs.map((paragraph, paragraphIndex) =>
        paragraphIndex === p
          ? {
              ...paragraph,
              runs: paragraph.runs.map((run, runIndex) =>
                runIndex === r ? withLabel(run, label) : run,
              ),
            }
          : paragraph,
      );
      updateProjection((projection) =>
        patchItem(projection, selectedItem.id, { ...selectedItem, paragraphs }),
      );
      void sendCommand({ cmd: 'setParagraphs', id: selectedItem.id, paragraphs });
    },
    [selectedItem, sendCommand, updateProjection],
  );

  const setParagraphs = useCallback(
    (id: string, paragraphs: ParagraphDto[]): void => {
      void sendCommand({ cmd: 'setParagraphs', id, paragraphs });
    },
    [sendCommand],
  );

  const insertAt = useCallback(
    (kind: NewItemSpec['kind'], hit: CanvasHit): void => {
      if (!doc) return;
      void sendCommand({
        cmd: 'insertItem',
        scope: hit.scope,
        index: hit.index,
        item: insertSpecAt(kind, hit, doc.projection),
      }).then((result) => {
        if (!result?.ok || !result.id) return;
        setSelectedId(result.id);
        setReveal({ id: result.id, nonce: Date.now(), sessionId: doc.sessionId });
        setStatus(
          t('app.status.inserted', {
            name: result.id,
            destination: insertDestinationLabel(hit.scope, t),
          }),
        );
      });
    },
    [doc, sendCommand, setSelectedId, setStatus, t],
  );

  const insertItem = useCallback(
    (kind: NewItemSpec['kind']): void => {
      if (!doc) return;
      if (selectedCell) {
        insertAt(kind, {
          scope: {
            kind: 'tablixCell',
            id: selectedCell.id,
            row: selectedCell.row,
            col: selectedCell.col,
          },
          index: 0,
          point: { x: 0.2, y: 0.2 },
        });
        return;
      }
      insertAt(kind, {
        scope: { kind: 'body' },
        index: doc.projection.page.body.items.length,
        point: { x: 2, y: 2 },
      });
    },
    [doc, insertAt, selectedCell],
  );

  const duplicateSelected = useCallback((): void => {
    if (selectedIds.length > 1) {
      flushNudge();
      void sendCommand({
        cmd: 'batch',
        commands: topLevelIds(selectedItems, selectedIds).map((id) => ({
          cmd: 'duplicateItem' as const,
          id,
        })),
      }).then((result) => {
        if (result?.ok && result.ids && result.ids.length > 0) setSelectedIds(result.ids);
      });
      return;
    }
    if (!selectedItem) return;
    void sendCommand({ cmd: 'duplicateItem', id: selectedItem.id }).then((result) => {
      if (result?.ok && result.id) setSelectedId(result.id);
    });
  }, [
    flushNudge,
    selectedIds,
    selectedItem,
    selectedItems,
    sendCommand,
    setSelectedId,
    setSelectedIds,
  ]);

  const deleteSelected = useCallback((): void => {
    if (selectedItems.length === 0) return;
    flushNudge();
    const ids = topLevelIds(selectedItems, selectedIds);
    if (ids.length === 0) return;
    if (ids.length === 1) {
      void sendCommand({ cmd: 'deleteItem', id: ids[0]! }).then((result) => {
        if (result?.ok) setSelectedId(null);
      });
      return;
    }
    void sendCommand({
      cmd: 'batch',
      commands: ids.map((id) => ({ cmd: 'deleteItem' as const, id })),
    }).then((result) => {
      if (result?.ok) setSelectedIds([]);
    });
  }, [flushNudge, selectedIds, selectedItems, sendCommand, setSelectedId, setSelectedIds]);

  const copyCells = useCallback(
    (cut: boolean, selection: SelectedCell): void => {
      if (!doc) return;
      const tablix = findItem(doc.projection, selection.id);
      if (tablix?.kind !== 'tablix') return;
      const cells = selectionCopyCells(tablix, selection);
      if (cells.length === 0) return;
      void window.api.copyCells(doc.sessionId, selection.id, cells).then((result) => {
        if (!result.ok) {
          setError(apiErrorMessage(result, translator, t('app.error.copy')));
          return;
        }
        markClipboard(doc.sessionId);
        const count = result.cells?.done ?? cells.length;
        setStatus(t(cut ? 'app.status.cutCellsCopied' : 'app.status.copiedCells', { count }));
      });
    },
    [doc, markClipboard, setError, setStatus, t, translator],
  );

  const cellsToCopy = selectedCell ?? (selectedIds.length > 1 ? contentCells : null);

  const pasteCellsAt = useCallback(
    (id: string, row: number, col: number): void => {
      if (!doc) return;
      void window.api.pasteCells(doc.sessionId, id, row, col).then((result) => {
        if (!result.ok) {
          setError(apiErrorMessage(result, translator, t('app.error.paste')));
          return;
        }
        const { done = 0, total = 0, source } = result.cells ?? {};
        if (source === 'items' && total > done)
          setStatus(t('app.status.pastedFirstItem', { total }));
        else if (total > done) setStatus(t('app.status.pastedCellsPartial', { done, total }));
        else setStatus(t('app.status.pastedCells', { count: done }));
      });
    },
    [doc, setError, setStatus, t, translator],
  );

  const pasteCells = useCallback((): boolean => {
    if (!cellSelection) return false;
    const anchor = pasteAnchorCell(cellSelection);
    pasteCellsAt(cellSelection.id, anchor.row, anchor.col);
    return true;
  }, [cellSelection, pasteCellsAt]);

  const copySelected = useCallback((): void => {
    if (cellsToCopy) {
      copyCells(false, cellsToCopy);
      return;
    }
    const ids = topLevelIds(selectedItems, selectedIds);
    if (!doc || ids.length === 0) return;
    void window.api.copy(doc.sessionId, ids).then((result) => {
      if (!result.ok) {
        setError(apiErrorMessage(result, translator, t('app.error.copy')));
        return;
      }
      markClipboard(doc.sessionId);
      setStatus(
        ids.length === 1
          ? t('app.status.copied', { name: ids[0]! })
          : t('app.status.copiedMany', { count: ids.length }),
      );
    });
  }, [
    cellsToCopy,
    copyCells,
    doc,
    markClipboard,
    selectedIds,
    selectedItems,
    setError,
    setStatus,
    t,
    translator,
  ]);

  const cutSelected = useCallback((): void => {
    if (cellsToCopy) {
      copyCells(true, cellsToCopy);
      return;
    }
    const ids = topLevelIds(selectedItems, selectedIds);
    if (!doc || ids.length === 0) return;
    flushNudge();
    void window.api.cut(doc.sessionId, ids).then((result) => {
      if (!result.ok) {
        setError(apiErrorMessage(result, translator, t('app.error.cut')));
        return;
      }
      markClipboard(doc.sessionId);
      setSelectedIds([]);
      setStatus(
        ids.length === 1
          ? t('app.status.cut', { name: ids[0]! })
          : t('app.status.cutMany', { count: ids.length }),
      );
    });
  }, [
    cellsToCopy,
    copyCells,
    doc,
    flushNudge,
    markClipboard,
    selectedIds,
    selectedItems,
    setError,
    setSelectedIds,
    setStatus,
    t,
    translator,
  ]);

  const pasteAt = useCallback(
    (scope: ScopeRef, index: number): void => {
      if (!doc) return;
      if (scope.kind === 'tablixCell') {
        const anchor =
          cellSelection?.id === scope.id && isCellSelected(scope, cellSelection)
            ? pasteAnchorCell(cellSelection)
            : scope;
        pasteCellsAt(scope.id, anchor.row, anchor.col);
        return;
      }
      void window.api.paste(doc.sessionId, scope, index).then((result) => {
        if (!result.ok) {
          setError(apiErrorMessage(result, translator, t('app.error.paste')));
          return;
        }
        if (result.ids && result.ids.length > 0) setSelectedIds(result.ids);
        else if (result.id) setSelectedId(result.id);
        setStatus(
          result.ids && result.ids.length > 1
            ? t('app.status.pastedMany', { count: result.ids.length })
            : t('app.status.pasted', { name: result.id ?? '' }),
        );
      });
    },
    [
      cellSelection,
      doc,
      pasteCellsAt,
      setError,
      setSelectedId,
      setSelectedIds,
      setStatus,
      t,
      translator,
    ],
  );

  const setPageSize = useCallback(
    (width: Length, height: Length): void => {
      if (!doc) return;
      updateProjection((projection) => ({
        ...projection,
        page: { ...projection.page, width, height },
      }));
      void sendCommand({ cmd: 'setPageSize', width, height });
    },
    [doc, sendCommand, updateProjection],
  );

  const setPageMargins = useCallback(
    (margins: { top: Length; bottom: Length; left: Length; right: Length }): void => {
      if (!doc) return;
      updateProjection((projection) => ({
        ...projection,
        page: { ...projection.page, margins },
      }));
      void sendCommand({ cmd: 'setPageMargins', ...margins });
    },
    [doc, sendCommand, updateProjection],
  );

  const setRegionHeight = useCallback(
    (region: 'pageHeader' | 'pageFooter' | 'body', height: Length): void => {
      void sendCommand({ cmd: 'setRegionHeight', region, height });
    },
    [sendCommand],
  );

  const setSectionWidth = useCallback(
    (width: Length): void => {
      void sendCommand({ cmd: 'setSectionWidth', width });
    },
    [sendCommand],
  );

  const setHeaderFooterOptions = useCallback(
    (
      region: 'pageHeader' | 'pageFooter',
      options: { printOnFirstPage?: boolean; printOnLastPage?: boolean },
    ): void => {
      void sendCommand({ cmd: 'setHeaderFooterOptions', region, ...options });
    },
    [sendCommand],
  );

  const setRegionPresent = useCallback(
    (region: 'pageHeader' | 'pageFooter', present: boolean): void => {
      void sendCommand({ cmd: 'setRegionPresent', region, present });
    },
    [sendCommand],
  );

  const setReportCode = useCallback(
    (code: string): void => {
      if (!doc) return;
      updateProjection((projection) => ({
        ...projection,
        meta: { ...projection.meta, code: { ...projection.meta.code, text: code } },
      }));
      void sendCommand({ cmd: 'setReportCode', code });
    },
    [doc, sendCommand, updateProjection],
  );

  const resizeColumn = useCallback(
    (id: string, column: number, width: Length): void => {
      void sendCommand({ cmd: 'resizeColumn', id, column, width });
    },
    [sendCommand],
  );

  const resizeRow = useCallback(
    (id: string, row: number, height: Length): void => {
      void sendCommand({ cmd: 'resizeRow', id, row, height });
    },
    [sendCommand],
  );

  const addRow = useCallback(
    (id: string, row: number, where?: 'above' | 'below'): void => {
      void sendCommand({ cmd: 'addRow', id, row, where });
    },
    [sendCommand],
  );

  const deleteRow = useCallback(
    (id: string, row: number): void => {
      void sendCommand({ cmd: 'deleteRow', id, row });
    },
    [sendCommand],
  );

  const addColumn = useCallback(
    (id: string, column: number, where?: 'left' | 'right'): void => {
      void sendCommand({ cmd: 'addColumn', id, column, where });
    },
    [sendCommand],
  );

  const deleteColumn = useCallback(
    (id: string, column: number): void => {
      void sendCommand({ cmd: 'deleteColumn', id, column });
    },
    [sendCommand],
  );

  const deleteRows = useCallback(
    (id: string, rows: number[]): void => {
      void sendCommand({ cmd: 'deleteRows', id, rows });
    },
    [sendCommand],
  );

  const deleteColumns = useCallback(
    (id: string, columns: number[]): void => {
      void sendCommand({ cmd: 'deleteColumns', id, columns });
    },
    [sendCommand],
  );

  const mergeCells = useCallback(
    (id: string, row: number, col: number, rowSpan: number, colSpan: number): void => {
      void sendCommand({ cmd: 'mergeCells', id, row, col, rowSpan, colSpan });
    },
    [sendCommand],
  );

  const unmergeCells = useCallback(
    (id: string, row: number, col: number): void => {
      void sendCommand({ cmd: 'unmergeCells', id, row, col });
    },
    [sendCommand],
  );

  const selectAndReveal = useCallback(
    (id: string): void => {
      setSelectedId(id);
      if (doc) setReveal({ id, nonce: Date.now(), sessionId: doc.sessionId });
    },
    [doc, setSelectedId],
  );

  const selectParent = useCallback((): void => {
    if (!doc) return;
    if (selectedCell) {
      setSelectedId(selectedCell.id);
      return;
    }
    if (!selectedId) return;
    const parent = findParentItemId(doc.projection, selectedId);
    setSelectedId(parent ?? null);
    if (parent) setReveal({ id: parent, nonce: Date.now(), sessionId: doc.sessionId });
  }, [doc, selectedCell, selectedId, setSelectedId]);

  return {
    selectedId,
    selectedIds,
    selectedItems,
    movableIds,
    selectedIsCellContent,
    selectedItem,
    setSelectedId,
    setSelectedIds,
    toggleItemSelection,
    selectedCell,
    setSelectedCell,
    selectCell,
    selectCellForContext,
    menuHit,
    showContextMenu,
    selectAndReveal,
    selectParent,
    reveal: revealState && revealState.sessionId === sessionId ? revealState : null,
    flushNudge: () => flushRef.current(),
    nudge,
    moveTo,
    moveMany,
    moveItemToScope,
    setItemLocation,
    setItemSize,
    resizeItem,
    resizeMany,
    resizeColumn,
    resizeRow,
    addRow,
    deleteRow,
    addColumn,
    deleteColumn,
    deleteRows,
    deleteColumns,
    mergeCells,
    unmergeCells,
    setItemStyle,
    previewItems,
    zOrder,
    setItemOptions,
    setItemPageBreak,
    setItemName,
    setVisibility,
    setMemberVisibility,
    applyGroupProperties,
    addRowToGroup,
    addColumnToGroup,
    addRowOutsideGroup,
    addRowInsideGroup,
    addTotalRow,
    addRowGroup,
    addColumnGroup,
    deleteRowGroup,
    setTablixFilters,
    setImageOptions,
    setRunText,
    setRunLabel,
    setParagraphs,
    insertItem,
    insertAt,
    duplicateSelected,
    deleteSelected,
    copySelected,
    cutSelected,
    pasteAt,
    pasteCells,
    hasClipboard: tabHasClipboard,
    setPageSize,
    setPageMargins,
    setRegionHeight,
    setSectionWidth,
    setHeaderFooterOptions,
    setRegionPresent,
    setReportCode,
    batchEdit,
  };
}
