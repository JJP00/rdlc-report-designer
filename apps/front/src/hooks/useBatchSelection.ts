import type { ItemDto, ProjectionDto } from '@rdlc-designer/contracts';
import { useMemo } from 'react';
import { findItem } from '@/lib/projection';
import { selectedCellContents, type SelectedCell } from '@/lib/tablix';

export interface BatchSelection {
  items: ItemDto[];
  movableIds: string[];
  fromCells: boolean;
}

export function useBatchSelection(options: {
  projection: ProjectionDto | null;
  selectedIds: string[];
  selectedItems: ItemDto[];
  movableIds: string[];
  selectedCell: SelectedCell | null;
}): BatchSelection {
  const { projection, selectedIds, selectedItems, movableIds, selectedCell } = options;

  const cellContents = useMemo(() => {
    if (!projection || !selectedCell || selectedIds.length > 0) return [];
    const tablix = findItem(projection, selectedCell.id);
    if (tablix?.kind !== 'tablix') return [];
    return selectedCellContents(tablix, selectedCell);
  }, [projection, selectedCell, selectedIds]);

  if (selectedItems.length > 1) return { items: selectedItems, movableIds, fromCells: false };
  if (cellContents.length > 1) return { items: cellContents, movableIds: [], fromCells: true };
  return { items: [], movableIds: [], fromCells: false };
}
