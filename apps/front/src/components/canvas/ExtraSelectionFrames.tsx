import type Konva from 'konva';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Group, Rect } from 'react-konva';
import { measureSelection } from './useSelectionMeasure';

/**
 * Marcos discontinuos de la **multiselección** (U3): se miden del nodo Konva
 * real y se pintan por refs (sin estado de React) para no re-renderizar el
 * stage ni caer en bucles de efecto.
 */
export function ExtraSelectionFrames({
  stageRef,
  ids,
  revision,
}: {
  stageRef: RefObject<Konva.Stage | null>;
  /** Ids separados por `|` (una sola prop estable). */
  ids: string;
  /** Cambia con la proyección: fuerza una remedición cuando algo se mueve. */
  revision: unknown;
}): ReactNode {
  const rectsRef = useRef(new Map<string, Konva.Rect>());
  const groupRef = useRef<Konva.Group | null>(null);
  const list = ids.length > 0 ? ids.split('|') : [];

  useEffect(() => {
    const stage = stageRef.current;
    const group = groupRef.current;
    if (!stage || !group) return;
    const wanted = new Set(ids.length > 0 ? ids.split('|') : []);
    for (const [id, rect] of rectsRef.current) {
      const measured = wanted.has(id) ? measureSelection(stage, id) : null;
      if (measured) rect.setAttrs({ ...measured, visible: true });
      else rect.visible(false);
    }
    group.getLayer()?.batchDraw();
    // `ids`/`revision` son las señales de cambios en la selección o el dibujo.
  }, [ids, revision, stageRef]);

  if (list.length === 0) return null;
  return (
    <Group ref={groupRef} listening={false}>
      {list.map((id) => (
        <Rect
          key={id}
          ref={(node) => {
            if (node) rectsRef.current.set(id, node);
            else rectsRef.current.delete(id);
          }}
          stroke="#2563eb"
          strokeWidth={1.5}
          dash={[5, 4]}
          strokeScaleEnabled={false}
          visible={false}
        />
      ))}
    </Group>
  );
}
