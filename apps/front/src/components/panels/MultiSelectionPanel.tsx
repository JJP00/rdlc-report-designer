import type {
  BatchableCommand,
  BorderSides,
  ItemDto,
  StyleDto,
  StylePatch,
} from '@rdlc-designer/contracts';
import { DEFAULT_FONT_FAMILY } from '@rdlc-designer/contracts';
import type { ReactNode } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  Bold,
  Italic,
  Trash2,
  Underline,
} from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '@rdlc-designer/i18n/react';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/number-input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { BorderField } from '@/components/panels/BorderField';
import { PaddingSection } from '@/components/panels/PaddingSection';
import { useStylePreview } from '@/hooks/scrubPreviewContext';
import { useAvailableFonts } from '@/hooks/useAvailableFonts';
import {
  alignBoxes,
  alignCommands,
  distributeCommands,
  topLevelIds,
  type AlignBox,
} from '@/lib/align';
import { effectiveTextStyle, sameStyleValue, toPt } from '@/lib/style';

export interface MultiSelectionPanelProps {
  items: ItemDto[];
  movableIds: string[];
  onBatchEdit: (commands: BatchableCommand[]) => void;
  isCellContentId?: (id: string) => boolean;
  label?: 'elementos' | 'celdas';
}

function common<T>(
  items: ItemDto[],
  read: (item: ItemDto) => T,
  equals: (a: T, b: T) => boolean = sameStyleValue,
): T | undefined {
  if (items.length === 0) return undefined;
  const first = read(items[0]!);
  return items.every((item) => equals(read(item), first)) ? first : undefined;
}

function textStyleOf(item: ItemDto): StyleDto | undefined {
  return item.kind === 'textbox' ? effectiveTextStyle(item) : item.style;
}

export function MultiSelectionPanel({
  items,
  movableIds,
  onBatchEdit,
  isCellContentId,
  label = 'elementos',
}: MultiSelectionPanelProps): ReactNode {
  const t = useT();
  const movable = alignBoxes(items, movableIds);
  const count = items.length;
  const deletableIds = useMemo(
    () =>
      topLevelIds(
        items,
        items.map((item) => item.id),
      ),
    [items],
  );

  const styledItems = useMemo(() => {
    if (!isCellContentId) return items;
    const styled = new Set(items.map((item) => item.id).filter((id) => !isCellContentId(id)));
    return items.filter((item) => styled.has(item.id));
  }, [items, isCellContentId]);

  const previewStyle = useStylePreview(styledItems.map((item) => item.id));

  const styleBatch = (patch: StylePatch): void => {
    if (styledItems.length === 0) return;
    onBatchEdit(styledItems.map((item) => ({ cmd: 'setStyle', id: item.id, style: patch })));
  };

  return (
    <div className="flex flex-col gap-3 border-b p-3" data-testid="multi-selection-panel">
      <header className="text-sm font-medium">
        {t('panels.multiSelection.title')}
        <span className="ml-1 text-xs font-normal text-muted-foreground">
          {label === 'celdas'
            ? t('panels.multiSelection.countCells', { count })
            : t('panels.multiSelection.countItems', { count })}
        </span>
        <p className="mt-0.5 text-xs font-normal text-muted-foreground">
          {t('panels.multiSelection.hint')}
        </p>
      </header>

      <TextSection items={styledItems} onStyle={styleBatch} onPreview={previewStyle} />
      <BoxSection items={styledItems} onStyle={styleBatch} onPreview={previewStyle} />
      <VisibilitySection items={items} onBatchEdit={onBatchEdit} />
      <AlignSection movable={movable} onBatchEdit={onBatchEdit} />

      <Button
        variant="outline"
        size="sm"
        className="text-destructive"
        onClick={() => onBatchEdit(deletableIds.map((id) => ({ cmd: 'deleteItem', id })))}
      >
        <Trash2 data-icon="inline-start" />
        {t(
          label === 'celdas'
            ? 'panels.multiSelection.deleteCells'
            : 'panels.multiSelection.deleteItems',
          { count },
        )}
      </Button>
    </div>
  );
}

const DEFAULT_FONT_SIZE_PT = 10;
const DEFAULT_TEXT_COLOR = '#111827';
const DEFAULT_BACKGROUND = '#ffffff';

function TextSection({
  items,
  onStyle,
  onPreview,
}: {
  items: ItemDto[];
  onStyle: (patch: StylePatch) => void;
  onPreview: (patch: StylePatch | null) => void;
}): ReactNode {
  const t = useT();
  const fonts = useAvailableFonts();
  const disabled = items.length === 0;
  const familyOptions = useMemo(() => {
    const all = new Set([DEFAULT_FONT_FAMILY, ...fonts]);
    for (const item of items) {
      const family = textStyleOf(item)?.fontFamily;
      if (family) all.add(family);
    }
    return [...all].sort((a, b) => a.localeCompare(b, 'es'));
  }, [fonts, items]);

  const family = common(items, (item) => textStyleOf(item)?.fontFamily ?? DEFAULT_FONT_FAMILY);
  const sizePt = useMemo(() => {
    if (items.length === 0) return null;
    const sizes = items.map(
      (item) => textStyleOf(item)?.fontSize ?? { value: DEFAULT_FONT_SIZE_PT, unit: 'pt' as const },
    );
    const pt = Math.round(toPt(sizes[0]!) * 100) / 100;
    return sizes.every((size) => Math.abs(toPt(size) - pt) < 0.01) ? pt : null;
  }, [items]);

  const bold = !disabled && items.every((item) => textStyleOf(item)?.fontWeight === 'Bold');
  const italic = !disabled && items.every((item) => textStyleOf(item)?.fontStyle === 'Italic');
  const underlined =
    !disabled && items.every((item) => textStyleOf(item)?.textDecoration === 'Underline');
  const color = common(items, (item) => textStyleOf(item)?.color ?? DEFAULT_TEXT_COLOR);
  const background = common(
    items,
    (item) => textStyleOf(item)?.backgroundColor ?? DEFAULT_BACKGROUND,
  );

  return (
    <section className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">
        {t('panels.multiSelection.text')}
      </span>
      <div className="flex items-center gap-1.5">
        <select
          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
          value={family ?? ''}
          aria-label={t('panels.multiSelection.fontFamily')}
          disabled={disabled}
          onChange={(event) => {
            if (event.target.value) onStyle({ fontFamily: event.target.value });
          }}
        >
          <option value="">—</option>
          {familyOptions.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <NumberInput
          value={sizePt}
          placeholder="—"
          min={1}
          max={200}
          suffix="pt"
          label={t('panels.multiSelection.fontSize')}
          step={1}
          perPx={0.1}
          decimals={0}
          disabled={disabled}
          onCommit={(value) => onStyle({ fontSize: { value: Math.round(value), unit: 'pt' } })}
          onPreview={(value) =>
            onPreview(
              value === null ? null : { fontSize: { value: Math.round(value), unit: 'pt' } },
            )
          }
          className="h-8 w-20 text-sm"
        />
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          variant={bold ? 'secondary' : 'ghost'}
          size="icon-sm"
          aria-label={t('panels.multiSelection.bold')}
          aria-pressed={bold}
          disabled={disabled}
          onClick={() => onStyle({ fontWeight: bold ? 'Normal' : 'Bold' })}
        >
          <Bold />
        </Button>
        <Button
          variant={italic ? 'secondary' : 'ghost'}
          size="icon-sm"
          aria-label={t('panels.multiSelection.italic')}
          aria-pressed={italic}
          disabled={disabled}
          onClick={() => onStyle({ fontStyle: italic ? 'Normal' : 'Italic' })}
        >
          <Italic />
        </Button>
        <Button
          variant={underlined ? 'secondary' : 'ghost'}
          size="icon-sm"
          aria-label={t('panels.multiSelection.underline')}
          aria-pressed={underlined}
          disabled={disabled}
          onClick={() => onStyle({ textDecoration: underlined ? 'None' : 'Underline' })}
        >
          <Underline />
        </Button>
        <label className="ml-1 flex items-center gap-1 text-xs text-muted-foreground">
          {t('panels.multiSelection.textColor', { mixed: color === undefined ? 'yes' : 'no' })}
          <input
            type="color"
            aria-label={t('panels.multiSelection.textColorAria')}
            value={/^#[0-9a-fA-F]{6}$/.test(color ?? '') ? color! : DEFAULT_TEXT_COLOR}
            disabled={disabled}
            onChange={(event) => onStyle({ color: event.target.value })}
            className="h-7 w-9 cursor-pointer rounded border"
          />
        </label>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          {t('panels.multiSelection.backgroundColor', {
            mixed: background === undefined ? 'yes' : 'no',
          })}
          <input
            type="color"
            aria-label={t('panels.multiSelection.backgroundColorAria')}
            value={/^#[0-9a-fA-F]{6}$/.test(background ?? '') ? background! : DEFAULT_BACKGROUND}
            disabled={disabled}
            onChange={(event) => onStyle({ backgroundColor: event.target.value })}
            className="h-7 w-9 cursor-pointer rounded border"
          />
        </label>
      </div>
    </section>
  );
}

function BoxSection({
  items,
  onStyle,
  onPreview,
}: {
  items: ItemDto[];
  onStyle: (patch: StylePatch) => void;
  onPreview: (patch: StylePatch | null) => void;
}): ReactNode {
  const mixedSides = useMemo(() => {
    const sides: (keyof BorderSides)[] = ['top', 'left', 'bottom', 'right'];
    const mixed = new Set<keyof BorderSides>();
    const sideOf = (item: ItemDto, side: keyof BorderSides): unknown =>
      item.style?.border?.[side] ?? { style: 'None' };
    for (const side of sides) {
      const first = sideOf(items[0]!, side);
      if (items.some((item) => !sameStyleValue(sideOf(item, side), first))) mixed.add(side);
    }
    return mixed;
  }, [items]);

  return (
    <section className="flex flex-col gap-2">
      <BorderField
        border={items[0]?.style?.border}
        mixedSides={mixedSides}
        onSetStyle={onStyle}
        onPreviewStyle={onPreview}
      />
      <PaddingSection
        padding={common(items, (item) => item.style?.padding)}
        onSetStyle={onStyle}
        onPreviewStyle={onPreview}
      />
    </section>
  );
}

function VisibilitySection({
  items,
  onBatchEdit,
}: {
  items: ItemDto[];
  onBatchEdit: (commands: BatchableCommand[]) => void;
}): ReactNode {
  const t = useT();
  const effectiveHidden = (item: ItemDto): boolean | string =>
    item.hidden === true
      ? true
      : item.hidden === false || item.hidden === undefined
        ? false
        : item.hidden;
  const hidden = common(items, effectiveHidden);
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-16 shrink-0 text-xs text-muted-foreground">
        {t('panels.visibility.label')}
      </span>
      <select
        className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
        aria-label={t('panels.multiSelection.visibilityAria')}
        value={hidden === true ? 'hidden' : hidden === false ? 'visible' : ''}
        onChange={(event) => {
          if (!event.target.value) return;
          const next = event.target.value === 'hidden' ? true : null;
          onBatchEdit(items.map((item) => ({ cmd: 'setVisibility', id: item.id, hidden: next })));
        }}
      >
        <option value="">—</option>
        <option value="visible">{t('panels.visibility.visible')}</option>
        <option value="hidden">{t('panels.visibility.hidden')}</option>
      </select>
    </div>
  );
}

function AlignSection({
  movable,
  onBatchEdit,
}: {
  movable: AlignBox[];
  onBatchEdit: (commands: BatchableCommand[]) => void;
}): ReactNode {
  const t = useT();
  return (
    <section className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">
        {t('panels.align.title', { state: movable.length < 2 ? 'insufficient' : 'ok' })}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        <AlignButton
          label={t('panels.align.left')}
          icon={<AlignStartVertical />}
          disabled={movable.length < 2}
          onClick={() => onBatchEdit(alignCommands(movable, 'left'))}
        />
        <AlignButton
          label={t('panels.align.centerHorizontal')}
          icon={<AlignCenterVertical />}
          disabled={movable.length < 2}
          onClick={() => onBatchEdit(alignCommands(movable, 'centerX'))}
        />
        <AlignButton
          label={t('panels.align.right')}
          icon={<AlignEndVertical />}
          disabled={movable.length < 2}
          onClick={() => onBatchEdit(alignCommands(movable, 'right'))}
        />
        <AlignButton
          label={t('panels.align.top')}
          icon={<AlignStartHorizontal />}
          disabled={movable.length < 2}
          onClick={() => onBatchEdit(alignCommands(movable, 'top'))}
        />
        <AlignButton
          label={t('panels.align.middleVertical')}
          icon={<AlignCenterHorizontal />}
          disabled={movable.length < 2}
          onClick={() => onBatchEdit(alignCommands(movable, 'middleY'))}
        />
        <AlignButton
          label={t('panels.align.bottom')}
          icon={<AlignEndHorizontal />}
          disabled={movable.length < 2}
          onClick={() => onBatchEdit(alignCommands(movable, 'bottom'))}
        />
      </div>
      <span className="text-xs font-medium text-muted-foreground">
        {t('panels.align.distributeTitle', { state: movable.length < 3 ? 'insufficient' : 'ok' })}
      </span>
      <div className="flex items-center gap-1">
        <AlignButton
          label={t('panels.align.distributeHorizontal')}
          icon={<AlignHorizontalDistributeCenter />}
          disabled={movable.length < 3}
          onClick={() => onBatchEdit(distributeCommands(movable, 'x'))}
        />
        <AlignButton
          label={t('panels.align.distributeVertical')}
          icon={<AlignVerticalDistributeCenter />}
          disabled={movable.length < 3}
          onClick={() => onBatchEdit(distributeCommands(movable, 'y'))}
        />
      </div>
    </section>
  );
}

function AlignButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  disabled: boolean;
  onClick: () => void;
}): ReactNode {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={label}
          onClick={onClick}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
