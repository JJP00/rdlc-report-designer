import { IntlMessageFormat } from 'intl-messageformat';
import { lookup, type CatalogKey, type CatalogShape } from './catalog.js';
import { en } from './catalogs/en/index.js';
import { es } from './catalogs/es/index.js';
import { DEFAULT_LOCALE, normalizeLocale, PSEUDO_LOCALE, type Locale } from './locale.js';
import { pseudoCatalog } from './pseudo.js';

export type MessageParams = Record<string, string | number>;

export interface Translator {
  readonly locale: Locale | typeof PSEUDO_LOCALE;
  t(key: CatalogKey, params?: MessageParams): string;
  has(key: string): boolean;
  tUnsafe(key: string, params?: MessageParams): string | undefined;
}

const CATALOGS: Record<Locale, CatalogShape<typeof en>> = { en, es };
const PSEUDO = pseudoCatalog(en);

const FORMATTER_CACHE = new Map<string, Map<string, IntlMessageFormat>>();

function isPlain(message: string): boolean {
  return !message.includes('{') && !message.includes("'");
}

function formatterFor(locale: string, message: string): IntlMessageFormat {
  let cache = FORMATTER_CACHE.get(locale);
  if (!cache) {
    cache = new Map<string, IntlMessageFormat>();
    FORMATTER_CACHE.set(locale, cache);
  }
  const cached = cache.get(message);
  if (cached) return cached;
  const formatter = new IntlMessageFormat(message, locale, undefined, { ignoreTag: true });
  cache.set(message, formatter);
  return formatter;
}

function format(locale: string, message: string, params?: MessageParams): string {
  if (isPlain(message)) return message;
  try {
    return formatterFor(locale, message).format(params ?? {}) as string;
  } catch (error) {
    console.error(`[i18n] mensaje ICU inválido (${locale}): ${message}`, error);
    return message;
  }
}

function makeTranslator(
  locale: Locale | typeof PSEUDO_LOCALE,
  messages: CatalogShape<typeof en>,
): Translator {
  const formatLocale = locale === PSEUDO_LOCALE ? DEFAULT_LOCALE : locale;

  const tUnsafe = (key: string, params?: MessageParams): string | undefined => {
    const source = lookup(messages, key) ?? lookup(en, key);
    if (source === undefined) return undefined;
    return format(formatLocale, source, params);
  };

  return {
    locale,
    t: (key, params) => {
      const message = tUnsafe(key, params);
      if (message === undefined) {
        console.error(`[i18n] clave inexistente: ${key}`);
        return key;
      }
      return message;
    },
    has: (key) => lookup(messages, key) !== undefined || lookup(en, key) !== undefined,
    tUnsafe,
  };
}

export function createTranslator(locale: Locale | typeof PSEUDO_LOCALE): Translator {
  if (locale === PSEUDO_LOCALE) return makeTranslator(PSEUDO_LOCALE, PSEUDO);
  return makeTranslator(locale, CATALOGS[locale] ?? en);
}

export function createTranslatorFor(raw: string | null | undefined): Translator {
  const trimmed = raw?.trim().toLowerCase();
  if (trimmed === PSEUDO_LOCALE) return createTranslator(PSEUDO_LOCALE);
  return createTranslator(normalizeLocale(trimmed) ?? DEFAULT_LOCALE);
}

export const ERROR_REASON_PREFIX = 'errors.';
export const ERROR_FALLBACK_PREFIX = 'errors.fallback.';

export function translateError(
  t: Translator,
  error: { reason?: string; code?: string },
  params?: MessageParams,
): string | undefined {
  if (error.reason) {
    const byReason = t.tUnsafe(`${ERROR_REASON_PREFIX}${error.reason}`, params);
    if (byReason !== undefined) return byReason;
  }
  if (error.code) return t.tUnsafe(`${ERROR_FALLBACK_PREFIX}${error.code}`, params);
  return undefined;
}
