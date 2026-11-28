import { useT } from '@rdlc-designer/i18n/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Sigma,
  Trash2,
  Type,
} from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  addRun,
  duplicateParagraph,
  duplicateRun,
  moveParagraph,
  moveRun,
  removeParagraph,
  removeRun,
  setParagraphStyle,
  setRunStyle,
  toggleRunKind,
  updateRun,
} from '@/lib/textEditor';
import { RunEditor } from './RunEditor';
import type { ChangeParagraphs, TextDraft } from './useTextDraft';

const ALIGN_OPTIONS = [
  {
    align: 'Left',
    icon: AlignLeft,
    titleKey: 'text.editor.alignLeft',
    ariaKey: 'text.editor.alignLeftAria',
  },
  {
    align: 'Center',
    icon: AlignCenter,
    titleKey: 'text.editor.alignCenter',
    ariaKey: 'text.editor.alignCenterAria',
  },
  {
    align: 'Right',
    icon: AlignRight,
    titleKey: 'text.editor.alignRight',
    ariaKey: 'text.editor.alignRightAria',
  },
] as const;

function AlignButtons({
  active,
  align: current,
  changeParagraphs,
}: {
  active: number;
  align: string | undefined;
  changeParagraphs: ChangeParagraphs;
}): ReactNode {
  const t = useT();
  return ALIGN_OPTIONS.map(({ align, icon: Icon, titleKey, ariaKey }) => (
    <Button
      key={align}
      variant={current === align ? 'secondary' : 'ghost'}
      size="icon-xs"
      title={t(titleKey)}
      aria-label={t(ariaKey, { index: active + 1 })}
      aria-pressed={current === align}
      onClick={() =>
        changeParagraphs((paragraphs) =>
          setParagraphStyle(paragraphs, active, { textAlign: align }),
        )
      }
    >
      <Icon />
    </Button>
  ));
}

/** Bloque del párrafo activo: su alineación, sus acciones y sus runs. */
export function ParagraphSection({ draft }: { draft: TextDraft }): ReactNode {
  const t = useT();
  const { paragraphs, active, changeParagraphs, runListRef, valueEditorsRef } = draft;
  const paragraphHeadingId = useId();
  const activeParagraph = paragraphs[active];

  return (
    <section aria-labelledby={paragraphHeadingId} className="rounded-lg border bg-muted/20 p-2">
      <header className="flex flex-wrap items-center gap-1">
        <h3 id={paragraphHeadingId} className="mr-1 text-xs font-semibold">
          {t('text.editor.paragraphRuns', {
            index: active + 1,
            runs: activeParagraph?.runs.length ?? 0,
          })}
        </h3>
        <AlignButtons
          active={active}
          align={activeParagraph?.style?.textAlign}
          changeParagraphs={changeParagraphs}
        />
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-xs"
            title={t('text.editor.duplicateParagraph')}
            aria-label={t('text.editor.duplicateParagraphAria', { index: active + 1 })}
            onClick={() => changeParagraphs((current) => duplicateParagraph(current, active))}
          >
            <Copy />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            title={t('text.editor.moveParagraphUp')}
            aria-label={t('text.editor.moveParagraphUpAria', { index: active + 1 })}
            disabled={active === 0}
            onClick={() => changeParagraphs((current) => moveParagraph(current, active, -1))}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            title={t('text.editor.moveParagraphDown')}
            aria-label={t('text.editor.moveParagraphDownAria', { index: active + 1 })}
            disabled={active === paragraphs.length - 1}
            onClick={() => changeParagraphs((current) => moveParagraph(current, active, 1))}
          >
            <ArrowDown />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            title={t('text.editor.removeParagraph')}
            aria-label={t('text.editor.removeParagraphAria', { index: active + 1 })}
            disabled={paragraphs.length <= 1}
            onClick={() => changeParagraphs((current) => removeParagraph(current, active))}
          >
            <Trash2 />
          </Button>
        </div>
      </header>

      <div ref={runListRef} className="mt-2 flex flex-col gap-2">
        {(activeParagraph?.runs ?? []).map((run, r) => (
          <RunEditor
            key={r}
            position={r + 1}
            run={run}
            fontListId="rdlc-font-families"
            canRemove={(activeParagraph?.runs.length ?? 0) > 1}
            canMoveUp={r > 0}
            canMoveDown={r < (activeParagraph?.runs.length ?? 0) - 1}
            onValue={(value) =>
              changeParagraphs(
                (current) => updateRun(current, active, r, { value }),
                `run:${active}:${r}:value`,
              )
            }
            onLabel={(label) =>
              changeParagraphs(
                (current) =>
                  updateRun(current, active, r, { label: label === '' ? undefined : label }),
                `run:${active}:${r}:label`,
              )
            }
            onStyle={(patch) =>
              changeParagraphs((current) => setRunStyle(current, active, r, patch))
            }
            onToggleKind={() => changeParagraphs((current) => toggleRunKind(current, active, r))}
            onDuplicate={() => changeParagraphs((current) => duplicateRun(current, active, r))}
            onMove={(delta) => changeParagraphs((current) => moveRun(current, active, r, delta))}
            onRemove={() => changeParagraphs((current) => removeRun(current, active, r))}
            valueRef={(handle) => {
              if (handle) valueEditorsRef.current.set(r, handle);
              else valueEditorsRef.current.delete(r);
            }}
          />
        ))}
      </div>

      {/* Al final de la lista: el run nuevo aparece justo encima. */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button
          variant="outline"
          size="xs"
          onClick={() => changeParagraphs((current) => addRun(current, active, 'text'))}
        >
          <Type /> {t('text.editor.addText')}
        </Button>
        <Button
          variant="outline"
          size="xs"
          onClick={() => changeParagraphs((current) => addRun(current, active, 'expression'))}
        >
          <Sigma /> {t('text.editor.addExpression')}
        </Button>
      </div>
    </section>
  );
}
