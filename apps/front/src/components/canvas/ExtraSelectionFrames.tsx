import type Konva from 'konva';
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Group, Rect } from 'react-konva';
import { measureSelection } from './useSelectionMeasure';

export function ExtraSelectionFrames({
  stageRef,
  ids,
  revision,
}: {
  stageRef: RefObject<Konva.Stage | null>;
  ids: string;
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
