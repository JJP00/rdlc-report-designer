import type { ItemDto, Length, ProjectionDto, ScopeRef, TablixDto } from '@rdlc-designer/contracts';

export function toCm(length: Length): number {
  switch (length.unit) {
    case 'cm':
      return length.value;
    case 'mm':
      return length.value / 10;
    case 'in':
      return length.value * 2.54;
    case 'pt':
      return (length.value * 2.54) / 72;
  }
}

export function cm(value: number): Length {
  return { value: Math.round(value * 10000) / 10000, unit: 'cm' };
}

export function sortByZIndex(items: ItemDto[]): ItemDto[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.zIndex ?? 0) - (b.item.zIndex ?? 0) || a.index - b.index)
    .map((entry) => entry.item);
}

export function findItem(projection: ProjectionDto, id: string): ItemDto | undefined {
  return flattenItems(projection).find((item) => item.id === id);
}

export function findSiblings(projection: ProjectionDto, id: string): ItemDto[] | undefined {
  const search = (items: ItemDto[]): ItemDto[] | undefined => {
    if (items.some((item) => item.id === id)) return items;
    for (const item of items) {
      if (item.kind === 'rectangle') {
        const found = search(item.children);
        if (found) return found;
      }
      if (item.kind === 'tablix') {
        for (const row of item.body.rows) {
          for (const cell of row.cells) {
            if (!cell?.content) continue;
            const found = search([cell.content]);
            if (found) return found;
          }
        }
      }
    }
    return undefined;
  };

  return (
    search(projection.page.header.items) ??
    search(projection.page.body.items) ??
    search(projection.page.footer.items)
  );
}

export function scopeInsideItem(
  projection: ProjectionDto,
  scope: ScopeRef,
  itemId: string,
): boolean {
  if (scope.kind === 'body' || scope.kind === 'pageHeader' || scope.kind === 'pageFooter') {
    return false;
  }

  let current: string | undefined = scope.id;
  while (current) {
    if (current === itemId) return true;
    current = findParentItemId(projection, current);
  }
  return false;
}

export function findItemScope(projection: ProjectionDto, id: string): ScopeRef | undefined {
  const search = (items: ItemDto[], scope: ScopeRef): ScopeRef | undefined => {
    for (const item of items) {
      if (item.id === id) return scope;
      if (item.kind === 'rectangle') {
        const found = search(item.children, { kind: 'rectangle', id: item.id });
        if (found) return found;
      }
      if (item.kind === 'tablix') {
        for (let row = 0; row < item.body.rows.length; row += 1) {
          const entry = item.body.rows[row]!;
          let col = 0;
          for (const cell of entry.cells) {
            const content = cell?.content;
            if (content) {
              const found = search([content], { kind: 'tablixCell', id: item.id, row, col });
              if (found) return found;
            }
            col += cell?.colSpan ?? 1;
          }
        }
      }
    }
    return undefined;
  };

  return (
    search(projection.page.header.items, { kind: 'pageHeader' }) ??
    search(projection.page.body.items, { kind: 'body' }) ??
    search(projection.page.footer.items, { kind: 'pageFooter' })
  );
}

export function tablixHeaderItems(tablix: TablixDto): ItemDto[] {
  const headers = tablix.headers;
  if (!headers) return [];

  const items: ItemDto[] = [];
  const push = (cell: ItemDto | null | undefined): void => {
    if (cell) items.push(cell);
  };
  for (const band of headers.columns) band.cells.forEach(push);
  for (const band of headers.rows) band.cells.forEach(push);
  for (const row of headers.corner) row.forEach(push);
  return items;
}

export function isCellContent(projection: ProjectionDto, id: string): boolean {
  for (const item of flattenItems(projection)) {
    if (item.kind !== 'tablix') continue;
    for (const row of item.body.rows) {
      for (const cell of row.cells) {
        if (cell?.content?.id === id) return true;
      }
    }
    if (tablixHeaderItems(item).some((header) => header.id === id)) return true;
  }
  return false;
}

export function findParentItemId(projection: ProjectionDto, id: string): string | undefined {
  const search = (items: ItemDto[], parent: ItemDto | undefined): string | undefined => {
    for (const item of items) {
      if (item.id === id) return parent?.id;
      if (item.kind === 'rectangle') {
        const found = search(item.children, item);
        if (found !== undefined) return found;
      }
      if (item.kind === 'tablix') {
        for (const row of item.body.rows) {
          for (const cell of row.cells) {
            if (!cell?.content) continue;
            if (cell.content.id === id) return item.id;
            const found = search([cell.content], item);
            if (found !== undefined) return found;
          }
        }
        for (const header of tablixHeaderItems(item)) {
          if (header.id === id) return item.id;
          const found = search([header], item);
          if (found !== undefined) return found;
        }
      }
    }
    return undefined;
  };

  for (const region of [projection.page.header, projection.page.body, projection.page.footer]) {
    const found = search(region.items, undefined);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function findItemInList(items: ItemDto[], id: string): ItemDto | undefined {
  for (const item of items) {
    if (item.id === id) return item;
    if (item.kind === 'rectangle') {
      const found = findItemInList(item.children, id);
      if (found) return found;
    }
    if (item.kind === 'tablix') {
      for (const row of item.body.rows) {
        for (const cell of row.cells) {
          if (cell?.content) {
            const found = findItemInList([cell.content], id);
            if (found) return found;
          }
        }
      }
      for (const header of tablixHeaderItems(item)) {
        const found = findItemInList([header], id);
        if (found) return found;
      }
    }
  }
  return undefined;
}

export function flattenItems(projection: ProjectionDto): ItemDto[] {
  const items: ItemDto[] = [];

  const walk = (list: ItemDto[]): void => {
    for (const item of list) {
      items.push(item);
      if (item.kind === 'rectangle') walk(item.children);
      if (item.kind === 'tablix') {
        for (const row of item.body.rows) {
          for (const cell of row.cells) {
            if (cell?.content) walk([cell.content]);
          }
        }
        walk(tablixHeaderItems(item));
      }
    }
  };

  walk(projection.page.header.items);
  walk(projection.page.body.items);
  walk(projection.page.footer.items);
  return items;
}

function mapKeep<T>(list: T[], fn: (value: T) => T): T[] {
  let changed = false;
  const next = list.map((value) => {
    const mapped = fn(value);
    if (mapped !== value) changed = true;
    return mapped;
  });
  return changed ? next : list;
}

export function patchItem(
  projection: ProjectionDto,
  id: string,
  patch: Partial<ItemDto>,
): ProjectionDto {
  function patchIn(items: ItemDto[]): ItemDto[] {
    return mapKeep(items, patchOne);
  }

  function patchOne(item: ItemDto): ItemDto {
    if (item.id === id) return { ...item, ...patch } as ItemDto;
    if (item.kind === 'rectangle') {
      const children = patchIn(item.children);
      return children === item.children ? item : { ...item, children };
    }
    if (item.kind === 'tablix') {
      const rows = mapKeep(item.body.rows, (row) => {
        const cells = mapKeep(row.cells, (cell) => {
          if (!cell?.content) return cell;
          const content = patchOne(cell.content);
          return content === cell.content ? cell : { ...cell, content };
        });
        return cells === row.cells ? row : { ...row, cells };
      });
      const headers = item.headers ? patchHeaders(item.headers) : undefined;
      if (rows === item.body.rows && headers === item.headers) return item;
      return {
        ...item,
        body: rows === item.body.rows ? item.body : { ...item.body, rows },
        ...(headers ? { headers } : {}),
      };
    }
    return item;
  }

  function patchHeaders(
    headers: NonNullable<TablixDto['headers']>,
  ): NonNullable<TablixDto['headers']> {
    const patchCell = (cell: ItemDto | null): ItemDto | null => (cell ? patchOne(cell) : null);
    const patchBand = <T extends { cells: (ItemDto | null)[] }>(band: T): T => {
      const cells = mapKeep(band.cells, patchCell);
      return cells === band.cells ? band : { ...band, cells };
    };
    const columns = mapKeep(headers.columns, patchBand);
    const rows = mapKeep(headers.rows, patchBand);
    const corner = mapKeep(headers.corner, (row) => mapKeep(row, patchCell));
    if (columns === headers.columns && rows === headers.rows && corner === headers.corner) {
      return headers;
    }
    return { ...headers, columns, rows, corner };
  }

  const { header, body, footer } = projection.page;
  const headerItems = patchIn(header.items);
  const bodyItems = patchIn(body.items);
  const footerItems = patchIn(footer.items);
  if (headerItems === header.items && bodyItems === body.items && footerItems === footer.items) {
    return projection;
  }

  return {
    ...projection,
    page: {
      ...projection.page,
      header: headerItems === header.items ? header : { ...header, items: headerItems },
      body: bodyItems === body.items ? body : { ...body, items: bodyItems },
      footer: footerItems === footer.items ? footer : { ...footer, items: footerItems },
    },
  };
}

export function countItems(projection: ProjectionDto): {
  total: number;
  byKind: Record<string, number>;
} {
  const items = flattenItems(projection);
  const byKind: Record<string, number> = {};

  for (const item of items) {
    byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
  }

  return { total: items.length, byKind };
}

export function formatKinds(byKind: Record<string, number>): string {
  return Object.entries(byKind)
    .map(([kind, count]) => `${count} ${kind}`)
    .join(', ');
}

export function collectIds(projection: ProjectionDto): Set<string> {
  return new Set(flattenItems(projection).map((item) => item.id));
}
