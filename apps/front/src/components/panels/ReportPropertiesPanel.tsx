import type { ReactNode } from 'react';
import { useState } from 'react';
import { useT } from '@rdlc-designer/i18n/react';
import { ReportPropertiesForm, type ReportPropertiesFormProps } from './ReportPropertiesForm';
import { reportPropertiesSignature } from './reportPropertiesSignature';

export type ReportPropertiesPanelProps = Omit<ReportPropertiesFormProps, 'variant'>;

export function ReportPropertiesPanel({
  projection,
  ...form
}: ReportPropertiesPanelProps): ReactNode {
  const t = useT();
  const [tab, setTab] = useState('page');
  return (
    <section aria-label={t('report.properties.title')} className="flex flex-col">
      <header className="flex flex-col gap-1 border-b p-3">
        <h2 className="text-sm font-semibold">{t('report.properties.title')}</h2>
        <p className="text-xs text-muted-foreground">
          {t('report.properties.subtitle', { name: projection.reportName })}
        </p>
      </header>
      <ReportPropertiesForm
        key={reportPropertiesSignature(projection)}
        projection={projection}
        {...form}
        tab={tab}
        onTabChange={setTab}
        variant="panel"
      />
    </section>
  );
}
