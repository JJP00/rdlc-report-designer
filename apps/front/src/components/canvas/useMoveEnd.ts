import type { Length, ProjectionDto, ScopeRef } from '@rdlc-designer/contracts';
import type Konva from 'konva';
import type { RefObject } from 'react';
import type { DropInfo } from '@/lib/dragTypes';
import { cm, findItem, findItemScope, scopeInsideItem, toCm } from '@/lib/projection';
import type { PaperLayout } from './bands';
import { hitAtEvent, round4, sameScope } from './canvasHit';

export function useMoveEnd({
  stageRef,
  projection,
  zoom,
  layout,
  selectedId,
  extraSelectedIds,
  onMoveTo,
  onMoveMany,
  onMoveItemToScope,
}: {
  stageRef: RefObject<Konva.Stage | null>;
  projection: ProjectionDto;
  zoom: number;
  layout: PaperLayout;
  selectedId: string | null | undefined;
  extraSelectedIds: string[];
  onMoveTo: ((id: string, top: Length, left: Length, drop?: DropInfo) => void) | undefined;
  onMoveMany: ((ids: string[], dx: Length, dy: Length) => void) | undefined;
  onMoveItemToScope:
    ((id: string, scope: ScopeRef, index: number, top: Length, left: Length) => void) | undefined;
}): (id: string, top: Length, left: Length, drop?: DropInfo) => void {
  return (id, top, left, drop) => {
    const stage = stageRef.current;
    const group = [selectedId, ...extraSelectedIds].filter((value): value is string => !!value);
    if (group.length > 1 && group.includes(id) && onMoveMany) {
      const origin = findItem(projection, id);
      if (origin) {
        const dTop = toCm(top) - toCm(origin.top);
        const dLeft = toCm(left) - toCm(origin.left);
        if (round4(dTop) === 0 && round4(dLeft) === 0) return;
        onMoveMany(group, cm(round4(dLeft)), cm(round4(dTop)));
        return;
      }
    }
    if (drop && stage && onMoveItemToScope) {
      const hit = hitAtEvent(stage, zoom, layout, drop);
      const current = findItemScope(projection, id);
      const dropsOnBand =
        hit !== undefined &&
        (hit.scope.kind === 'body' ||
          hit.scope.kind === 'pageHeader' ||
          hit.scope.kind === 'pageFooter');
      const rectangleKeepsChild = current?.kind !== 'rectangle' || !dropsOnBand;
      if (
        hit &&
        current &&
        !sameScope(current, hit.scope) &&
        !scopeInsideItem(projection, hit.scope, id) &&
        rectangleKeepsChild
      ) {
        onMoveItemToScope(
          id,
          hit.scope,
          hit.index,
          cm(round4(Math.max(0, hit.point.y - drop.grabCm.y))),
          cm(round4(Math.max(0, hit.point.x - drop.grabCm.x))),
        );
        return;
      }
    }
    onMoveTo?.(id, top, left);
  };
}
