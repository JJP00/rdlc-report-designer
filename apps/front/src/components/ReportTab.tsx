import { useT } from '@rdlc-designer/i18n/react';
import type { TablixDto, TablixMemberDto } from '@rdlc-designer/contracts';
import { useMemo, type ReactNode } from 'react';
import { CanvasColumn } from '@/components/CanvasColumn';
import { EditorBanners } from '@/components/EditorBanners';
import { EditorToolbar } from '@/components/EditorToolbar';
import { InspectorColumn } from '@/components/InspectorColumn';
import { LeftPanels } from '@/components/LeftPanels';
import { StatusBar } from '@/components/StatusBar';
import { FormatToolbar } from '@/components/panels/FormatToolbar';
import { ProblemsPanel } from '@/components/ProblemsPanel';
import { useStylePreview } from '@/hooks/scrubPreviewContext';
import type { ItemEditing } from '@/hooks/useItemEditing';
import type { WorkspaceCore } from '@/hooks/useWorkspace';
import type { PanelLayoutApi } from '@/hooks/usePanelLayout';
import { useBatchSelection } from '@/hooks/useBatchSelection';
import { useLintFindings } from '@/hooks/useLintFindings';
import { countLintSeverities } from '@/lib/lint';
import { countItems, formatKinds } from '@/lib/projection';
import { effectiveTextStyle } from '@/lib/style';

export interface ReportTabProps {
  core: WorkspaceCore;
  items: ItemEditing;
  structureTablix: TablixDto | undefined;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onZoomFitWidth: () => void;
  onFitZoomChange: (zoom: number | null) => void;
  showVariables: boolean;
  onToggleVariables: () => void;
  showHierarchy: boolean;
  onToggleHierarchy: () => void;
  onOpenProperties: () => void;
  onOpenPalette: () => void;
  onEditText: (id: string) => void;
  onOpenGroupProperties: (
    tablixId: string,
    axis: 'row' | 'column',
    member: TablixMemberDto,
  ) => void;
  onOpenTablixFilters: (tablixId: string) => void;
  onResolveConflict: () => void;
  onPickExpression: (expression: string, name: string) => void;
  tabStrip: ReactNode;
  panels: PanelLayoutApi;
  problemsOpen: boolean;
  onProblemsOpenChange: (open: boolean) => void;
}

export function ReportTab(props: ReportTabProps): ReactNode {
  const {
    core,
    items,
    theme,
    onToggleTheme,
    zoom,
    onZoomChange,
    onZoomFitWidth,
    showVariables,
    onToggleVariables,
    showHierarchy,
    onToggleHierarchy,
    onOpenProperties,
    onOpenPalette,
    tabStrip,
    panels,
  } = props;
  const { doc, busy, recents, open, save, saveAs, createNew, openPath, close, undo, redo } = core;
  const { selectedId, selectedItem } = items;
  const previewStyle = useStylePreview(items.selectedIds);

  return (
    <>
      <EditorToolbar
        hasDocument={doc !== null}
        hasSelection={selectedItem !== undefined}
        selectedId={selectedId}
        busy={busy}
        zoom={zoom}
        showVariables={showVariables}
        showHierarchy={showHierarchy}
        showInspector={!panels.layout.inspectorCollapsed}
        theme={theme}
        recents={recents}
        onNew={createNew}
        onOpen={open}
        onOpenRecent={openPath}
        onSave={() => void save()}
        onSaveAs={() => void saveAs()}
        onClose={close}
        onOpenProperties={onOpenProperties}
        onOpenPalette={onOpenPalette}
        onToggleVariables={onToggleVariables}
        onToggleHierarchy={onToggleHierarchy}
        onToggleInspector={() => panels.setInspectorCollapsed(!panels.layout.inspectorCollapsed)}
        onToggleTheme={onToggleTheme}
        onDuplicate={items.duplicateSelected}
        onDelete={items.deleteSelected}
        onUndo={() => void undo()}
        onRedo={() => void redo()}
        onZoomChange={onZoomChange}
        onZoomFitWidth={onZoomFitWidth}
      />

      <FormatToolbar
        style={
          selectedItem
            ? selectedItem.kind === 'textbox'
              ? effectiveTextStyle(selectedItem)
              : selectedItem.style
            : undefined
        }
        onSetStyle={items.setItemStyle}
        onPreviewStyle={previewStyle}
        disabled={selectedItem === undefined}
        onInsert={items.insertItem}
        insertDisabled={doc === null}
      />

      {tabStrip}

      <div
        role={doc !== null ? 'tabpanel' : undefined}
        id={doc !== null ? `panel-${doc.sessionId}` : undefined}
        aria-labelledby={doc !== null ? `tab-${doc.sessionId}` : undefined}
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col"
      >
        <ReportBody key={doc?.sessionId ?? 'empty'} {...props} />
      </div>
    </>
  );
}

function ReportBody({
  core,
  items,
  structureTablix,
  zoom,
  onZoomChange,
  onFitZoomChange,
  showVariables,
  showHierarchy,
  onEditText,
  onOpenGroupProperties,
  onOpenTablixFilters,
  onResolveConflict,
  onPickExpression,
  panels,
  problemsOpen,
  onProblemsOpenChange,
}: ReportTabProps): ReactNode {
  const { doc, status, error, dirty, conflict, fileMissing, reloads, hasBackend, setError } = core;
  const { selectedId, selectedIds, selectedItems, movableIds, selectedCell } = items;
  const t = useT();
  const stats = useMemo(() => (doc ? countItems(doc.projection) : null), [doc]);

  const findings = useLintFindings({
    sessionId: doc?.sessionId ?? null,
    projection: doc?.projection ?? null,
    enabled: hasBackend,
  });
  const problems = useMemo(() => countLintSeverities(findings), [findings]);

  const batchSelection = useBatchSelection({
    projection: doc?.projection ?? null,
    selectedIds,
    selectedItems,
    movableIds,
    selectedCell,
  });

  return (
    <>
      <EditorBanners
        error={error}
        conflict={conflict}
        fileMissing={fileMissing}
        hasBackend={hasBackend}
        onDismissError={() => setError(null)}
        onResolveConflict={onResolveConflict}
      />

      <main className="flex min-h-0 flex-1">
        <LeftPanels
          projection={doc?.projection ?? null}
          showHierarchy={showHierarchy}
          showVariables={showVariables}
          selectedId={selectedId}
          selectedCell={selectedCell}
          onSelectItem={items.selectAndReveal}
          onSelectCell={items.selectCell}
          onPickExpression={onPickExpression}
          panels={panels}
        />

        <CanvasColumn
          projection={doc?.projection ?? null}
          zoom={zoom}
          selectedId={selectedId}
          selectedIds={selectedIds}
          selectedCell={selectedCell}
          menuHit={items.menuHit}
          hasClipboard={items.hasClipboard}
          reveal={items.reveal}
          editing={items}
          onOpenReport={core.open}
          recents={core.recents}
          onOpenRecent={core.openPath}
          onZoomChange={onZoomChange}
          onFitZoomChange={onFitZoomChange}
          onOpenGroupProperties={onOpenGroupProperties}
          onEditText={onEditText}
        />

        <InspectorColumn
          tablix={structureTablix}
          selectedCell={selectedCell}
          items={items}
          batchSelection={batchSelection}
          projection={doc?.projection ?? null}
          onOpenGroupProperties={onOpenGroupProperties}
          onOpenTablixFilters={onOpenTablixFilters}
          onEditText={onEditText}
          panels={panels}
        />
      </main>

      {problemsOpen && doc ? (
        <ProblemsPanel
          findings={findings}
          projection={doc.projection}
          onSelectItem={items.selectAndReveal}
          onClose={() => onProblemsOpenChange(false)}
          panels={panels}
        />
      ) : null}

      <StatusBar
        status={status}
        path={doc?.path ?? null}
        dirty={dirty}
        stats={
          stats
            ? t('app.status.stats', { count: stats.total, kinds: formatKinds(stats.byKind) })
            : null
        }
        reloads={reloads}
        problems={doc ? problems : null}
        problemsOpen={problemsOpen}
        onToggleProblems={() => onProblemsOpenChange(!problemsOpen)}
      />
    </>
  );
}
