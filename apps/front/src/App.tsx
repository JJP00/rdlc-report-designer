import { useT } from '@rdlc-designer/i18n/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { type GroupPropertiesRequest } from '@/components/DocumentDialogs';
import { ReportTab } from '@/components/ReportTab';
import { TabStrip } from '@/components/TabStrip';
import { WorkspaceDialogs } from '@/components/WorkspaceDialogs';
import { CommandPalette } from '@/components/panels/CommandPalette';
import { UpdateDialog } from '@/components/UpdateDialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ScrubPreviewContext } from '@/hooks/scrubPreviewContext';
import { UpdaterContext } from '@/hooks/updaterContext';
import { useEditorKeys } from '@/hooks/useEditorKeys';
import { useFileDrop } from '@/hooks/useFileDrop';
import { useItemEditing } from '@/hooks/useItemEditing';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePaletteActions } from '@/hooks/usePaletteActions';
import { usePanelLayout } from '@/hooks/usePanelLayout';
import { useQaHooks } from '@/hooks/useQaHooks';
import { useTheme } from '@/hooks/useTheme';
import { useUpdater } from '@/hooks/useUpdater';
import { useWorkspace } from '@/hooks/useWorkspace';
import { insertIntoExpressionEditor } from '@/lib/expressionEditor';
import { findItem } from '@/lib/projection';
import { findOwnerTablix } from '@/lib/tablix';

export function App(): ReactNode {
  const core = useWorkspace();
  const items = useItemEditing(core);
  const t = useT();
  const updater = useUpdater();

  const [fitZoom, setFitZoom] = useState<number | null>(null);
  const { theme, toggleTheme } = useTheme();
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [groupProperties, setGroupProperties] = useState<GroupPropertiesRequest | null>(null);
  const [filtersTablixId, setFiltersTablixId] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const panels = usePanelLayout();
  const [problemsOpen, setProblemsOpen] = useState(false);

  const {
    doc,
    tabs,
    activeSessionId,
    ui,
    updateUi,
    hasBackend,
    conflict,
    closeTab,
    closeTabs,
    activateTab,
    moveTab,
  } = core;
  const { selectedIds, selectedItem, selectedCell, menuHit } = items;

  const setZoom = useCallback((value: number): void => updateUi({ zoom: value }), [updateUi]);
  const zoomFitWidth = useCallback((): void => {
    if (fitZoom !== null) setZoom(fitZoom);
  }, [fitZoom, setZoom]);
  const zoomReset = useCallback((): void => setZoom(1), [setZoom]);

  const showVariables = ui.showVariables;
  const showHierarchy = ui.showHierarchy;
  const narrow = useMediaQuery('(max-width: 1279px)');
  const toggleVariables = useCallback((): void => {
    if (narrow && !showVariables) {
      updateUi({ showVariables: true, showHierarchy: false });
      return;
    }
    updateUi({ showVariables: !showVariables });
  }, [narrow, showVariables, updateUi]);
  const toggleHierarchy = useCallback((): void => {
    if (narrow && !showHierarchy) {
      updateUi({ showHierarchy: true, showVariables: false });
      return;
    }
    updateUi({ showHierarchy: !showHierarchy });
  }, [narrow, showHierarchy, updateUi]);

  useEffect(() => {
    if (narrow && showVariables && showHierarchy) updateUi({ showHierarchy: false });
  }, [narrow, showVariables, showHierarchy, updateUi]);

  useEffect(() => {
    setPropertiesOpen(false);
    setPaletteOpen(false);
    setEditingTextId(null);
    setGroupProperties(null);
    setFiltersTablixId(null);
    setConflictOpen(false);
    setFitZoom(null);
  }, [activeSessionId]);

  useEffect(() => {
    setConflictOpen(conflict !== null);
  }, [conflict]);

  const { dropActive, dropHandlers } = useFileDrop({
    enabled: hasBackend,
    onOpenPaths: core.openPaths,
    onInvalid: core.setError,
  });

  const structureTablix = useMemo(() => {
    if (selectedItem?.kind === 'tablix') return selectedItem;
    if (!doc) return undefined;
    if (selectedCell) return findOwnerTablix(doc.projection, selectedCell.id);
    if (selectedItem) return findOwnerTablix(doc.projection, selectedItem.id);
    return undefined;
  }, [doc, selectedItem, selectedCell]);

  const filtersTablix = useMemo(() => {
    if (!doc || filtersTablixId === null) return null;
    const item = findItem(doc.projection, filtersTablixId);
    return item?.kind === 'tablix' ? item : null;
  }, [doc, filtersTablixId]);

  const editingText = useMemo(() => {
    if (!doc || editingTextId === null) return undefined;
    const item = findItem(doc.projection, editingTextId);
    return item?.kind === 'textbox' ? item : undefined;
  }, [doc, editingTextId]);

  useQaHooks(doc?.projection ?? null, menuHit, selectedIds);

  const pickExpression = useCallback(
    (expression: string, name: string): void => {
      if (insertIntoExpressionEditor(expression)) {
        core.setStatus(t('lib.app.insertedInEditor', { name }));
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(expression);
      }
      core.setStatus(t('lib.app.copiedToClipboard', { name, expression }));
    },
    [core, t],
  );

  useEditorKeys({
    core,
    items,
    selectedIds,
    zoomFitWidth,
    zoomReset,
    onTogglePalette: () => setPaletteOpen((value) => !value),
    onEditSelectedText: () => {
      if (items.selectedItem?.kind === 'textbox') setEditingTextId(items.selectedItem.id);
    },
  });

  const runPaletteAction = usePaletteActions({
    core,
    items,
    selectedItem,
    selectedIds,
    structureTablix,
    zoom: ui.zoom,
    setZoom,
    zoomFitWidth,
    zoomReset,
    toggleVariables,
    toggleHierarchy,
    toggleTheme,
    toggleProblems: () => setProblemsOpen((open) => !open),
    panels,
    checkUpdates: () => void updater.check(),
    setPropertiesOpen,
    setEditingTextId,
    setFiltersTablixId,
  });
  const activeTabIndex = tabs.findIndex((tab) => tab.sessionId === activeSessionId);

  return (
    <UpdaterContext.Provider value={updater}>
      <TooltipProvider>
        <div className="relative flex h-full flex-col bg-background" {...dropHandlers}>
          <a
            href="#lienzo"
            className="skip-link"
            onClick={(event) => {
              event.preventDefault();
              document.getElementById('lienzo')?.focus();
            }}
          >
            {t('lib.app.skipToCanvas')}
          </a>
          {dropActive ? (
            <div className="pointer-events-none absolute inset-3 z-40 flex items-center justify-center rounded-xl border-2 border-dashed border-primary/60 bg-primary/10 text-sm font-medium text-primary">
              {t('lib.app.dropOverlay')}
            </div>
          ) : null}

          <ScrubPreviewContext.Provider value={items.previewItems}>
            <ReportTab
              core={core}
              tabStrip={
                <TabStrip
                  tabs={tabs}
                  activeSessionId={activeSessionId}
                  onActivate={activateTab}
                  onMove={moveTab}
                  onClose={closeTab}
                  onCloseMany={closeTabs}
                />
              }
              items={items}
              structureTablix={structureTablix}
              theme={theme}
              onToggleTheme={toggleTheme}
              zoom={ui.zoom}
              onZoomChange={setZoom}
              onZoomFitWidth={zoomFitWidth}
              onFitZoomChange={setFitZoom}
              showVariables={showVariables}
              onToggleVariables={toggleVariables}
              showHierarchy={showHierarchy}
              onToggleHierarchy={toggleHierarchy}
              onOpenProperties={() => setPropertiesOpen(true)}
              onOpenPalette={() => setPaletteOpen(true)}
              onEditText={setEditingTextId}
              onOpenGroupProperties={(tablixId, axis, member) =>
                setGroupProperties({ tablixId, axis, member })
              }
              onOpenTablixFilters={setFiltersTablixId}
              onResolveConflict={() => setConflictOpen(true)}
              onPickExpression={pickExpression}
              panels={panels}
              problemsOpen={problemsOpen}
              onProblemsOpenChange={setProblemsOpen}
            />
          </ScrubPreviewContext.Provider>
        </div>

        <WorkspaceDialogs
          core={core}
          items={items}
          propertiesOpen={propertiesOpen}
          onPropertiesOpenChange={setPropertiesOpen}
          editingText={editingText}
          onEditingTextOpenChange={(open) => {
            if (!open) setEditingTextId(null);
          }}
          groupProperties={groupProperties}
          onCloseGroupProperties={() => setGroupProperties(null)}
          filtersTablix={filtersTablix}
          onCloseTablixFilters={() => setFiltersTablixId(null)}
          conflictOpen={conflictOpen}
          onConflictOpenChange={setConflictOpen}
        />

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          projection={doc?.projection ?? null}
          capabilities={{
            hasDocument: doc !== null,
            hasSelection: selectedItem !== undefined || selectedCell !== null,
            hasTextbox: selectedItem?.kind === 'textbox',
            hasTablix: structureTablix !== undefined,
            hasClipboard: items.hasClipboard,
            tabCount: tabs.length,
            activeTabIndex,
            hasSavedTab: tabs.some((tab) => !tab.dirty),
            canCheckUpdates: hasBackend,
          }}
          onSelectItem={items.selectAndReveal}
          onPickExpression={pickExpression}
          onAction={runPaletteAction}
          recents={core.recents}
          onOpenRecent={core.openPath}
        />

        <UpdateDialog />
      </TooltipProvider>
    </UpdaterContext.Provider>
  );
}
