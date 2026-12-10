import type { EnCatalog } from './catalogs/en/index.js';

export type CatalogShape<T> = {
  [K in keyof T]: T[K] extends string ? string : CatalogShape<T[K]>;
};

export type MessageKey<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${MessageKey<T[K]>}`;
}[keyof T & string];

export type CatalogKey = MessageKey<EnCatalog>;

export function walkKeys(catalog: CatalogShape<object>): string[] {
  const keys: string[] = [];
  const visit = (node: Record<string, unknown>, prefix: string): void => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof value === 'string') keys.push(path);
      else if (value && typeof value === 'object') visit(value as Record<string, unknown>, path);
    }
  };
  visit(catalog as Record<string, unknown>, '');
  return keys;
}

export function lookup(catalog: CatalogShape<object>, key: string): string | undefined {
  let node: unknown = catalog;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}
