import type { Length, ProjectionDto } from '@rdlc-designer/contracts';
import { useT } from '@rdlc-designer/i18n/react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { DialogBody, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ExpressionEditor } from './ExpressionEditor';
import { usePageDraft } from './pageDraft';
import {
  BandFields,
  BodyFields,
  MarginFields,
  PageSizeFields,
  PaperFields,
} from './ReportPageFields';

export interface ReportPropertiesFormProps {
  projection: ProjectionDto;
  onSetPageSize: (width: Length, height: Length) => void;
  onSetPageMargins: (margins: { top: Length; bottom: Length; left: Length; right: Length }) => void;
  onSetRegionHeight: (region: 'pageHeader' | 'pageFooter' | 'body', height: Length) => void;
  onSetSectionWidth: (width: Length) => void;
  onSetHeaderFooterOptions: (
    region: 'pageHeader' | 'pageFooter',
    options: { printOnFirstPage?: boolean; printOnLastPage?: boolean },
  ) => void;
  onSetRegionPresent: (region: 'pageHeader' | 'pageFooter', present: boolean) => void;
  onSetReportCode: (code: string) => void;
  variant?: 'dialog' | 'panel';
  tab?: string;
  onTabChange?: (tab: string) => void;
}

export function ReportPropertiesForm({
  projection,
  onSetPageSize,
  onSetPageMargins,
  onSetRegionHeight,
  onSetSectionWidth,
  onSetHeaderFooterOptions,
  onSetRegionPresent,
  onSetReportCode,
  variant = 'dialog',
  tab,
  onTabChange,
}: ReportPropertiesFormProps): ReactNode {
  const t = useT();
  const page = usePageDraft(projection, {
    onSetPageSize,
    onSetPageMargins,
    onSetRegionHeight,
    onSetSectionWidth,
    onSetHeaderFooterOptions,
    onSetRegionPresent,
  });
  const [code, setCode] = useState(() => projection.meta.code.text);
  const [internalTab, setInternalTab] = useState('page');
  const activeTab = tab ?? internalTab;
  const changeTab = onTabChange ?? setInternalTab;

  useEffect(() => {
    setCode(projection.meta.code.text);
  }, [projection.meta.code.text]);

  const uid = useId();

  const applyButton =
    activeTab === 'code' ? (
      <Button
        title={t('report.applyShortcut')}
        onClick={() => {
          onSetReportCode(code);
        }}
      >
        {t('report.apply')}
      </Button>
    ) : (
      <Button onClick={page.applyPage}>{t('report.apply')}</Button>
    );

  const pageTab = (
    <TabsContent
      value="page"
      className="flex flex-col gap-4 pt-2"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          event.preventDefault();
          page.requestApply();
        }
      }}
    >
      <PaperFields
        uid={uid}
        selectedPaper={page.selectedPaper}
        landscape={page.landscape}
        onSelectPaper={page.selectPaper}
        onSetOrientation={page.setOrientation}
      />
      <PageSizeFields
        width={page.width}
        height={page.height}
        onWidth={page.setWidth}
        onHeight={page.setHeight}
      />
      <MarginFields margins={page.margins} onChange={page.setMargin} />
      <BandFields
        uid={uid}
        variant={variant}
        header={page.header}
        footer={page.footer}
        onHeader={page.patchHeader}
        onFooter={page.patchFooter}
      />
      <BodyFields
        width={page.bodyWidth}
        height={page.bodyHeight}
        onWidth={page.setBodyWidth}
        onHeight={page.setBodyHeight}
      />

      {variant === 'panel' ? (
        <PanelFooter>
          <Button onClick={page.applyPage}>{t('report.apply')}</Button>
        </PanelFooter>
      ) : null}
    </TabsContent>
  );

  const codeTab = (
    <TabsContent value="code" className="flex flex-col gap-2 pt-2">
      <p className="text-xs text-muted-foreground">{t('report.code.note')}</p>
      <ExpressionEditor
        value={code}
        mode="code"
        ariaLabel={t('report.code.aria')}
        onCommit={setCode}
        onSubmit={(value) => {
          setCode(value);
          onSetReportCode(value);
        }}
      />
      {variant === 'panel' ? (
        <PanelFooter>
          <Button
            title={t('report.applyShortcut')}
            onClick={() => {
              onSetReportCode(code);
            }}
          >
            {t('report.apply')}
          </Button>
        </PanelFooter>
      ) : null}
    </TabsContent>
  );

  return (
    <Tabs
      value={activeTab}
      onValueChange={changeTab}
      className={variant === 'panel' ? 'gap-3 p-3' : 'min-h-0 flex-1 flex-col gap-3'}
    >
      <TabsList>
        <TabsTrigger value="page">{t('report.tab.page')}</TabsTrigger>
        <TabsTrigger value="code">{t('report.tab.code')}</TabsTrigger>
      </TabsList>

      {variant === 'dialog' ? (
        <DialogBody className="pr-1">
          {pageTab}
          {codeTab}
        </DialogBody>
      ) : (
        <>
          {pageTab}
          {codeTab}
        </>
      )}

      {variant === 'dialog' ? (
        <DialogFooter className="shrink-0">{applyButton}</DialogFooter>
      ) : null}
    </Tabs>
  );
}

function PanelFooter({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="sticky bottom-0 -mx-3 -mb-3 flex flex-col-reverse gap-2 border-t bg-background p-3 sm:flex-row sm:justify-end">
      {children}
    </div>
  );
}
