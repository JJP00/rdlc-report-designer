import { Eye, EyeOff, Sigma } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useT } from '@rdlc-designer/i18n/react';
import { Button } from '@/components/ui/button';
import { ExpressionDialog } from './ExpressionDialog';

export interface MemberVisibilityControlProps {
  hidden?: boolean | string;
  label: string;
  onChange: (hidden: boolean | string | null) => void;
}

export function MemberVisibilityControl({
  hidden,
  label,
  onChange,
}: MemberVisibilityControlProps): ReactNode {
  const t = useT();
  const [dialogOpen, setDialogOpen] = useState(false);
  const isExpression = typeof hidden === 'string';
  const isHidden = hidden === true || isExpression;

  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={
          isHidden
            ? t('panels.memberVisibility.show', { label })
            : t('panels.memberVisibility.hide', { label })
        }
        title={
          isHidden
            ? isExpression
              ? t('panels.memberVisibility.titleHiddenExpression', { label })
              : t('panels.memberVisibility.titleHiddenLiteral', { label })
            : t('panels.memberVisibility.titleVisible', { label })
        }
        onClick={() => onChange(isHidden ? null : true)}
        className="text-muted-foreground/70 hover:text-foreground"
      >
        {isHidden ? <EyeOff className="text-violet-500" /> : <Eye />}
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={t('panels.memberVisibility.expressionAria', { label })}
        title={t('panels.memberVisibility.expressionTitle')}
        onClick={() => setDialogOpen(true)}
        className="text-muted-foreground/70 hover:text-foreground"
      >
        <Sigma className={isExpression ? 'text-violet-500' : undefined} />
      </Button>

      {dialogOpen ? (
        <ExpressionDialog
          title={t('panels.memberVisibility.dialogTitle', { label })}
          value={isExpression ? hidden : ''}
          onClose={() => setDialogOpen(false)}
          onApply={(value) => {
            setDialogOpen(false);
            if (value.trim() !== '' && value !== hidden) onChange(value);
          }}
        />
      ) : null}
    </>
  );
}
