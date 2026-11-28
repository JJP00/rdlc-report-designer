import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '@rdlc-designer/i18n/react';
import { cn } from '@/lib/utils';
import {
  FORMAT_PRESETS,
  GENERAL_FORMAT,
  formatPresetId,
  isExpressionFormat,
  normalizeFormatInput,
  presetValue,
  type FormatSelection,
} from '@/lib/textFormat';
import { ExpressionEditor, type ExpressionEditorHandle } from './ExpressionEditor';

export interface FormatFieldProps {
  value: FormatSelection;
  onChange: (format: string | null) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
}

export function FormatField({
  value,
  onChange,
  ariaLabel,
  placeholder,
  className,
}: FormatFieldProps): ReactNode {
  const t = useT();
  const formatTitle = t('toolbar.formatField.title');
  const fieldAriaLabel = t('toolbar.formatField.ariaLabel', { label: ariaLabel });
  const editorRef = useRef<ExpressionEditorHandle | null>(null);
  const [manual, setManual] = useState<'custom' | 'expression' | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const lastSentRef = useRef<string | null | undefined>(undefined);

  const current = value === 'mixed' ? undefined : value;
  const text = draft ?? current ?? '';
  const expression = isExpressionFormat(text);
  const selected = manual ?? formatPresetId(value);

  if (draft !== null && normalizeFormatInput(draft) === (current ?? null)) setDraft(null);

  useEffect(() => {
    lastSentRef.current = undefined;
  }, [value]);

  const focusEditor = (caret: 'all' | 'end'): void => {
    requestAnimationFrame(() => editorRef.current?.focus(caret));
  };

  const commitValue = (next: string | null): void => {
    if (lastSentRef.current === next) return;
    if (value !== 'mixed' && next === (current ?? null)) return;
    lastSentRef.current = next;
    onChange(next);
  };

  const commitEditor = (raw: string): void => {
    if (draft === null && raw === text) return;
    const next = normalizeFormatInput(raw);
    commitValue(next);
    setManual(null);
    setDraft(next ?? '');
  };

  const changeSelection = (id: string): void => {
    if (id === 'general') {
      setDraft(null);
      setManual(null);
      commitValue(GENERAL_FORMAT);
      return;
    }
    const preset = presetValue(id);
    if (preset !== undefined) {
      setDraft(null);
      setManual(null);
      commitValue(preset);
      return;
    }
    if (id === 'expression') {
      setManual('expression');
      setDraft(isExpressionFormat(text) ? text : `=${text}`);
      focusEditor('end');
      return;
    }
    setManual('custom');
    setDraft(current !== undefined && !isExpressionFormat(current) ? current : '');
    focusEditor('all');
  };

  return (
    <div data-rdlc-format-field="" className={cn('flex flex-col gap-1.5', className)}>
      <select
        className="h-7 w-full rounded-md border border-input bg-background px-1 text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
        value={selected}
        aria-label={ariaLabel}
        title={formatTitle}
        onChange={(event) => changeSelection(event.target.value)}
      >
        {value === 'mixed' ? (
          <option value="mixed" disabled>
            {t('toolbar.formatField.mixed')}
          </option>
        ) : null}
        <option value="general">{t('toolbar.formatField.generalNoFormat')}</option>
        {FORMAT_PRESETS.map((preset) => (
          <option key={preset.id} value={preset.id}>
            {t(preset.labelKey)}
          </option>
        ))}
        <option value="custom">{t('toolbar.formatField.custom')}</option>
        <option value="expression">{t('toolbar.formatField.expression')}</option>
      </select>

      <div
        title={formatTitle}
        data-rdlc-format-expression={expression ? '' : undefined}
        data-rdlc-format-literal={expression ? undefined : ''}
      >
        <ExpressionEditor
          ref={editorRef}
          value={text}
          mode="expression"
          ariaLabel={fieldAriaLabel}
          placeholder={placeholder ?? t('toolbar.formatField.general')}
          onCommit={commitEditor}
          onCancel={() => {
            setDraft(null);
            setManual(null);
          }}
        />
      </div>
    </div>
  );
}
