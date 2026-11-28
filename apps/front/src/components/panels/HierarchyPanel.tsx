import type { ProjectionDto } from '@rdlc-designer/contracts';
import { useT } from '@rdlc-designer/i18n/react';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Grid3x3,
  Image,
  Layers,
  Minus,
  Square,
  Table,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { hierarchyTree, searchHierarchy, type HierarchyNode } from '@/lib/hierarchy';
import {
  countNodes,
  flattenVisible,
  indexOfKey,
  siblingSets,
  treeKeyboardTarget,
  TREE_KEYS,
} from '@/lib/hierarchyNav';
import { itemKindLabel } from '@/lib/palette';
import type { SelectedCell } from '@/lib/tablix';

export interface HierarchyPanelProps {
  projection: ProjectionDto;
  selectedId: string | null;
  selectedCell: SelectedCell | null;
  onSelectItem: (id: string) => void;
  onSelectCell: (cell: SelectedCell) => void;
}

const KIND_ICONS: Record<HierarchyNode['kind'], LucideIcon> = {
  region: Layers,
  cell: Grid3x3,
  textbox: Type,
  rectangle: Square,
  line: Minus,
  image: Image,
  tablix: Table,
  unknown: Square,
};

const TREE_KEY_SET = new Set(TREE_KEYS);

export function HierarchyPanel({
  projection,
  selectedId,
  selectedCell,
  onSelectItem,
  onSelectCell,
}: HierarchyPanelProps): ReactNode {
  const t = useT();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const rowElements = useRef(new Map<string, HTMLLIElement>());
  const tree = useMemo(() => hierarchyTree(projection, t), [projection, t]);
  const searching = query.trim().length > 0;
  const filtered = useMemo(() => searchHierarchy(tree, query), [tree, query]);
  const rows = useMemo(
    () => flattenVisible(filtered, searching ? new Set<string>() : collapsed),
    [filtered, searching, collapsed],
  );
  const sets = useMemo(() => siblingSets(tree), [tree]);

  const isSelected = (node: HierarchyNode): boolean => {
    if (node.kind === 'cell') {
      return (
        selectedCell !== null &&
        node.target?.kind === 'cell' &&
        selectedCell.id === node.target.id &&
        selectedCell.row === node.target.row &&
        selectedCell.col === node.target.col
      );
    }
    return node.target?.kind === 'item' && selectedId === node.target.id;
  };

  const focusedIndex = indexOfKey(rows, focusedKey);
  const selectedIndex = rows.findIndex(({ node }) => isSelected(node));
  const activeIndex =
    focusedIndex >= 0
      ? focusedIndex
      : selectedIndex >= 0
        ? selectedIndex
        : rows.length > 0
          ? 0
          : -1;
  const activeKey = activeIndex >= 0 ? rows[activeIndex]!.node.key : null;

  useEffect(() => {
    if (focusedKey === null) return;
    if (rows.length === 0 || indexOfKey(rows, focusedKey) < 0) {
      setFocusedKey(rows[0]?.node.key ?? null);
    }
  }, [rows, focusedKey]);

  const collapsibleKeys = useMemo(() => {
    const keys: string[] = [];
    const walk = (nodes: HierarchyNode[]): void => {
      for (const node of nodes) {
        if (node.children.length > 0) keys.push(node.key);
        walk(node.children);
      }
    };
    walk(filtered);
    return keys;
  }, [filtered]);
  const allCollapsed =
    collapsibleKeys.length > 0 && collapsibleKeys.every((key) => collapsed.has(key));

  const toggle = (key: string): void => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectNode = (node: HierarchyNode): void => {
    if (!node.target) return;
    if (node.target.kind === 'item') onSelectItem(node.target.id);
    else onSelectCell({ id: node.target.id, row: node.target.row, col: node.target.col });
  };

  const registerRow = (key: string, element: HTMLLIElement | null): void => {
    if (element) rowElements.current.set(key, element);
    else rowElements.current.delete(key);
  };

  const focusRow = (key: string): void => {
    const element = rowElements.current.get(key);
    if (!element) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: 'nearest' });
  };

  const focusAndSelect = (index: number): void => {
    const row = rows[index];
    if (!row) return;
    setFocusedKey(row.node.key);
    selectNode(row.node);
    focusRow(row.node.key);
  };

  const handleTreeKeyDown = (event: KeyboardEvent<HTMLUListElement>): void => {
    if (!TREE_KEY_SET.has(event.key)) return;
    const eventKey = (event.target as HTMLElement)
      .closest('li[role="treeitem"]')
      ?.getAttribute('data-hierarchy-key');
    const fromEvent = indexOfKey(rows, eventKey);
    const index = fromEvent >= 0 ? fromEvent : activeIndex;
    if (index < 0) return;
    event.preventDefault();
    const target = treeKeyboardTarget(rows, index, event.key);
    if (!target) return;
    if (target.type === 'focus' || target.type === 'select') {
      focusAndSelect(target.index);
      return;
    }
    setFocusedKey(target.key);
    setCollapsed((current) => {
      const next = new Set(current);
      if (target.type === 'expand') next.delete(target.key);
      else next.add(target.key);
      return next;
    });
    focusRow(target.key);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 border-b p-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">
            {t('tablix.hierarchy.title')}
          </span>
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-muted-foreground">{countNodes(filtered)}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={
                allCollapsed ? t('tablix.hierarchy.expandAll') : t('tablix.hierarchy.collapseAll')
              }
              title={
                allCollapsed ? t('tablix.hierarchy.expandAll') : t('tablix.hierarchy.collapseAll')
              }
              onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(collapsibleKeys))}
            >
              {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
            </Button>
          </div>
        </div>
        <Input
          className="h-7 text-xs"
          placeholder={t('tablix.hierarchy.searchPlaceholder')}
          aria-label={t('tablix.hierarchy.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <ul
        role="tree"
        aria-label={t('tablix.hierarchy.treeAria')}
        className="min-h-0 flex-1 overflow-auto p-1"
        onKeyDown={handleTreeKeyDown}
      >
        {rows.map(({ node, depth }) => {
          const selected = isSelected(node);
          const Icon = KIND_ICONS[node.kind];
          const hasChildren = node.children.length > 0;
          const expanded = hasChildren && !collapsed.has(node.key);
          const set = sets.get(node.key);
          return (
            <li
              key={node.key}
              ref={(element) => registerRow(node.key, element)}
              role="treeitem"
              data-hierarchy-key={node.key}
              aria-label={node.label}
              aria-level={depth + 1}
              aria-posinset={set?.posInSet}
              aria-setsize={set?.setSize}
              aria-selected={selected}
              aria-expanded={hasChildren ? expanded : undefined}
              tabIndex={node.key === activeKey ? 0 : -1}
              className="rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div
                className={`flex items-center rounded ${
                  selected ? 'bg-primary/10' : 'hover:bg-muted'
                }`}
                style={{ paddingLeft: 4 + depth * 12 }}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={t(
                      expanded ? 'tablix.hierarchy.collapseNode' : 'tablix.hierarchy.expandNode',
                      { label: node.label },
                    )}
                    title={t(expanded ? 'tablix.hierarchy.collapse' : 'tablix.hierarchy.expand')}
                    className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      setFocusedKey(node.key);
                      toggle(node.key);
                    }}
                  >
                    {expanded ? (
                      <ChevronDown className="size-3" />
                    ) : (
                      <ChevronRight className="size-3" />
                    )}
                  </button>
                ) : (
                  <span className="size-4 shrink-0" />
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  disabled={!node.target}
                  onClick={() => {
                    setFocusedKey(node.key);
                    selectNode(node);
                  }}
                  title={
                    node.kind === 'region' || node.kind === 'cell'
                      ? node.label
                      : itemKindLabel(node.kind)
                  }
                  className={`flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left text-[11px] transition-colors ${
                    selected
                      ? 'font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  } disabled:cursor-default`}
                >
                  <Icon aria-hidden className="size-3 shrink-0" />
                  <span className="truncate font-mono">{node.label}</span>
                </button>
              </div>
            </li>
          );
        })}
        {rows.length === 0 ? (
          <li className="p-2 text-xs text-muted-foreground">{t('tablix.hierarchy.noResults')}</li>
        ) : null}
      </ul>
    </div>
  );
}
