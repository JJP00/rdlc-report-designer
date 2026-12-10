import type {
  BatchableCommand,
  EmbeddedImageDto,
  ItemDto,
  Length,
  StylePatch,
  TablixDto,
  TablixMemberDto,
} from '@rdlc-designer/contracts';
import type { ReactNode } from 'react';
import type { ImageOptionsPatch } from '@/components/panels/ImagePanel';
import type { ItemOptionsPatch } from '@/components/panels/PropertiesPanel';
import { ItemPanels } from '@/components/panels/ItemPanels';
import { MultiSelectionPanel } from '@/components/panels/MultiSelectionPanel';
import { TablixStructurePanel } from '@/components/panels/TablixStructurePanel';
import type { SelectedCell } from '@/lib/tablix';

export interface InspectorPanelProps {
  tablix: TablixDto | undefined;
  selectedCell: SelectedCell | null;
  item: ItemDto | undefined;
  selectedItems: ItemDto[];
  movableIds: string[];
  cellBatch: boolean;
  onBatchEdit: (commands: BatchableCommand[]) => void;
  cellContent: boolean;
  onSelectCell: (cell: SelectedCell | null) => void;
  onAddRow: (id: string, row: number) => void;
  onDeleteRow: (id: string, row: number) => void;
  onAddColumn: (id: string, column: number) => void;
  onDeleteColumn: (id: string, column: number) => void;
  onSetLocation: (top: Length, left: Length) => void;
  onSetSize: (width: Length, height: Length) => void;
  onSetStyle: (patch: StylePatch) => void;
  onSetName: (name: string) => void;
  onSetVisibility: (hidden: boolean | string | null) => void;
  onSetItemOptions: (options: ItemOptionsPatch) => void;
  onSetPageBreak: (breakLocation: 'None' | 'Start' | 'End' | 'Between') => void;
  onSetMemberVisibility: (
    tablixId: string,
    axis: 'row' | 'column',
    path: number[],
    hidden: boolean | string | null,
  ) => void;
  onOpenGroupProperties: (
    tablixId: string,
    axis: 'row' | 'column',
    member: TablixMemberDto,
  ) => void;
  onAddRowToGroup: (tablixId: string, row: number, groupPath: number[]) => void;
  onAddColumnToGroup: (tablixId: string, column: number, groupPath: number[]) => void;
  onAddRowGroup: (tablixId: string, row: number, expression: string) => void;
  onAddColumnGroup: (tablixId: string, column: number, expression: string) => void;
  onDeleteRowGroup: (tablixId: string, axis: 'row' | 'column', path: number[]) => void;
  onResizeRow: (id: string, row: number, height: Length) => void;
  onResizeColumn: (id: string, column: number, width: Length) => void;
  onOpenTablixFilters: (tablixId: string) => void;
  onSetText: (p: number, r: number, value: string) => void;
  onSetLabel: (p: number, r: number, label: string | null) => void;
  onSetImageOptions: (patch: ImageOptionsPatch) => void;
  embeddedImages?: EmbeddedImageDto[];
  onEditText: (id: string) => void;
  reportProperties?: ReactNode;
}

export function InspectorPanel({
  tablix,
  selectedCell,
  item,
  selectedItems,
  movableIds,
  cellBatch,
  onBatchEdit,
  cellContent,
  onSelectCell,
  onAddRow,
  onDeleteRow,
  onAddColumn,
  onDeleteColumn,
  onSetLocation,
  onSetSize,
  onSetStyle,
  onSetName,
  onSetVisibility,
  onSetItemOptions,
  onSetPageBreak,
  onSetMemberVisibility,
  onOpenGroupProperties,
  onAddRowToGroup,
  onAddColumnToGroup,
  onAddRowGroup,
  onAddColumnGroup,
  onDeleteRowGroup,
  onResizeRow,
  onResizeColumn,
  onOpenTablixFilters,
  onSetText,
  onSetLabel,
  onSetImageOptions,
  embeddedImages,
  onEditText,
  reportProperties,
}: InspectorPanelProps): ReactNode {
  return (
    <aside className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background">
      {selectedItems.length > 1 ? (
        <MultiSelectionPanel
          items={selectedItems}
          movableIds={movableIds}
          onBatchEdit={onBatchEdit}
          label={cellBatch ? 'celdas' : 'elementos'}
        />
      ) : null}
      {selectedItems.length > 1 && !cellBatch ? null : tablix ? (
        <TablixStructurePanel
          tablix={tablix}
          selectedCell={selectedCell}
          onSelectCell={onSelectCell}
          onAddRow={(row) => onAddRow(tablix.id, row)}
          onDeleteRow={(row) => onDeleteRow(tablix.id, row)}
          onAddColumn={(column) => onAddColumn(tablix.id, column)}
          onDeleteColumn={(column) => onDeleteColumn(tablix.id, column)}
          onSetMemberVisibility={(axis, path, hidden) =>
            onSetMemberVisibility(tablix.id, axis, path, hidden)
          }
          onOpenGroupProperties={(axis, member) => onOpenGroupProperties(tablix.id, axis, member)}
          onAddRowToGroup={(row, groupPath) => onAddRowToGroup(tablix.id, row, groupPath)}
          onAddColumnToGroup={(column, groupPath) =>
            onAddColumnToGroup(tablix.id, column, groupPath)
          }
          onAddRowGroup={(row, expression) => onAddRowGroup(tablix.id, row, expression)}
          onAddColumnGroup={(column, expression) => onAddColumnGroup(tablix.id, column, expression)}
          onDeleteGroup={(axis, path) => onDeleteRowGroup(tablix.id, axis, path)}
          onResizeRow={(row, height) => onResizeRow(tablix.id, row, height)}
          onResizeColumn={(column, width) => onResizeColumn(tablix.id, column, width)}
          onOpenFilters={() => onOpenTablixFilters(tablix.id)}
        />
      ) : null}
      {selectedItems.length > 1
        ? null
        : (reportProperties ?? (
            <ItemPanels
              item={item}
              cellContent={cellContent}
              onSetLocation={onSetLocation}
              onSetSize={onSetSize}
              onSetStyle={onSetStyle}
              onSetName={onSetName}
              onSetVisibility={onSetVisibility}
              onSetItemOptions={onSetItemOptions}
              onSetPageBreak={onSetPageBreak}
              onSetText={onSetText}
              onSetLabel={onSetLabel}
              onSetImageOptions={onSetImageOptions}
              embeddedImages={embeddedImages}
              onEditText={onEditText}
            />
          ))}
    </aside>
  );
}
