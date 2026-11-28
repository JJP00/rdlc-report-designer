import type Konva from 'konva';
import { useEffect, useState, type RefObject } from 'react';
import { TEST_HOOKS_ENABLED } from '@/lib/testHooks';
import type { SelectedCell } from '@/lib/tablix';

export interface RectPx {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UseSelectionMeasureOptions {
  stageRef: RefObject<Konva.Stage | null>;
  selectedId?: string | null;
  selectedCell?: SelectedCell | null;
  projection: unknown;
  zoom: number;
}

export function useSelectionMeasure({
  stageRef,
  selectedId,
  selectedCell,
  projection,
  zoom,
}: UseSelectionMeasureOptions): RectPx | null {
  const [selectionRect, setSelectionRect] = useState<RectPx | null>(null);

  useEffect(() => {
    if (!TEST_HOOKS_ENABLED) return;
    (window as Window & { __rdlcCell?: SelectedCell | null }).__rdlcCell = selectedCell ?? null;
  }, [selectedCell]);

  useEffect(() => {
    const stage = stageRef.current;
    const measuredId = selectedId ?? selectedCell?.id ?? null;
    const rect = stage && measuredId ? measureSelection(stage, measuredId) : null;
    // Sin guarda de igualdad este efecto (que depende de la proyección y del
    // zoom) publica un objeto nuevo en cada pasada; con un bucle de drag de
    // Konva podía encadenar renders («Maximum update depth exceeded», BUG-47).
    setSelectionRect((previous) => (sameRect(previous, rect) ? previous : rect));

    if (TEST_HOOKS_ENABLED && measuredId) {
      (
        window as Window & {
          __rdlcSelection?: { id: string; rect: RectPx | null; zoom: number } | null;
        }
      ).__rdlcSelection = rect ? { id: measuredId, rect, zoom } : null;
    }
  }, [stageRef, selectedId, selectedCell, projection, zoom]);

  return selectionRect;
}

function sameRect(a: RectPx | null, b: RectPx | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export interface GroupMeasure {
  rect: RectPx;
  members: { id: string; rect: RectPx }[];
}

export function useGroupSelectionMeasure(options: {
  stageRef: RefObject<Konva.Stage | null>;
  idsKey: string;
  projection: unknown;
  zoom: number;
}): GroupMeasure | null {
  const { stageRef, idsKey, projection, zoom } = options;
  const [measure, setMeasure] = useState<GroupMeasure | null>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const ids = idsKey.length > 0 ? idsKey.split('|') : [];
    const clear = (): void => setMeasure((previous) => (previous === null ? previous : null));
    if (!stage || ids.length < 2) {
      clear();
      return;
    }

    const members = ids.flatMap((id) => {
      const rect = measureSelection(stage, id);
      return rect ? [{ id, rect }] : [];
    });
    if (members.length !== ids.length) {
      clear();
      return;
    }

    const left = Math.min(...members.map((member) => member.rect.x));
    const top = Math.min(...members.map((member) => member.rect.y));
    const right = Math.max(...members.map((member) => member.rect.x + member.rect.width));
    const bottom = Math.max(...members.map((member) => member.rect.y + member.rect.height));
    const next: GroupMeasure = {
      rect: { x: left, y: top, width: right - left, height: bottom - top },
      members,
    };
    setMeasure((previous) => (sameMeasure(previous, next) ? previous : next));
  }, [stageRef, idsKey, projection, zoom]);

  return measure;
}

function sameMeasure(a: GroupMeasure | null, b: GroupMeasure): boolean {
  if (!a || !sameRect(a.rect, b.rect)) return false;
  if (a.members.length !== b.members.length) return false;
  return a.members.every(
    (member, index) =>
      member.id === b.members[index]?.id && sameRect(member.rect, b.members[index]?.rect ?? null),
  );
}

export function measureSelection(stage: Konva.Stage, measuredId: string): RectPx | null {
  const node = stage.findOne((candidate: Konva.Node) => candidate.id() === measuredId);
  if (!node) return null;
  const measured = findOwnAdornment(node, ['tablix-border', 'item-box']) ?? node;
  return measured.getClientRect({ relativeTo: stage });
}

function findOwnAdornment(root: Konva.Node, names: string[]): Konva.Node | undefined {
  const wanted = new Set(names);
  let level: Konva.Node[] = (root as Konva.Container).getChildren?.() ?? [];
  while (level.length > 0) {
    const found = level.find((node) => wanted.has(node.name()));
    if (found) return found;
    const next: Konva.Node[] = [];
    for (const node of level) {
      const children = (node as Konva.Container).getChildren?.();
      if (children) next.push(...children);
    }
    level = next;
  }
  return undefined;
}
