import type {
  EmbeddedImageDto,
  ItemDto,
  Length,
  StylePatch,
  TextboxDto,
} from '@rdlc-designer/contracts';
import type { ReactNode } from 'react';
import { useT } from '@rdlc-designer/i18n/react';
import { ImagePanel, type ImageOptionsPatch } from '@/components/panels/ImagePanel';
import { PropertiesPanel, type ItemOptionsPatch } from '@/components/panels/PropertiesPanel';
import { TextPanel } from '@/components/panels/TextPanel';

export interface ItemPanelsProps {
  item: ItemDto | undefined;
  cellContent?: boolean;
  onSetLocation: (top: Length, left: Length) => void;
  onSetSize: (width: Length, height: Length) => void;
  onSetStyle: (patch: StylePatch) => void;
  onSetName: (name: string) => void;
  onSetVisibility: (hidden: boolean | string | null) => void;
  onSetItemOptions: (options: ItemOptionsPatch) => void;
  onSetPageBreak: (breakLocation: 'None' | 'Start' | 'End' | 'Between') => void;
  onSetText: (p: number, r: number, value: string) => void;
  onSetLabel: (p: number, r: number, label: string | null) => void;
  onSetImageOptions: (patch: ImageOptionsPatch) => void;
  embeddedImages?: EmbeddedImageDto[];
  onEditText: (id: string) => void;
}

export function ItemPanels({
  item,
  cellContent,
  onSetLocation,
  onSetSize,
  onSetStyle,
  onSetName,
  onSetVisibility,
  onSetItemOptions,
  onSetPageBreak,
  onSetText,
  onSetLabel,
  onSetImageOptions,
  embeddedImages,
  onEditText,
}: ItemPanelsProps): ReactNode {
  const t = useT();
  if (!item) {
    return <p className="p-4 text-xs text-muted-foreground">{t('panels.item.empty')}</p>;
  }

  return (
    <>
      <PropertiesPanel
        item={item}
        cellContent={cellContent}
        onSetLocation={onSetLocation}
        onSetSize={onSetSize}
        onSetStyle={onSetStyle}
        onSetName={onSetName}
        onSetVisibility={onSetVisibility}
        onSetItemOptions={onSetItemOptions}
        onSetPageBreak={onSetPageBreak}
      />
      {item.kind === 'textbox' ? (
        <TextPanel
          item={item as TextboxDto}
          onSetText={onSetText}
          onSetLabel={onSetLabel}
          onSetStyle={onSetStyle}
          onOpenEditor={() => onEditText(item.id)}
        />
      ) : null}
      {item.kind === 'image' ? (
        <ImagePanel
          item={item}
          onSetImageOptions={onSetImageOptions}
          onSetStyle={onSetStyle}
          embeddedImages={embeddedImages}
        />
      ) : null}
    </>
  );
}
