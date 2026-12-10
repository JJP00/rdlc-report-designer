export const LOCALES = ['en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

export const PSEUDO_LOCALE = 'qps-ploc';

export const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const language = raw.trim().toLowerCase().split(/[-_]/)[0];
  return isLocale(language) ? language : null;
}

export interface LocaleSources {
  saved?: string | null;
  env?: string | null;
  system?: string | null;
}

export function resolveEffectiveLocale(sources: LocaleSources): Locale | typeof PSEUDO_LOCALE {
  const env = sources.env?.trim().toLowerCase();
  if (env === PSEUDO_LOCALE) return PSEUDO_LOCALE;
  const fromEnv = normalizeLocale(env);
  if (fromEnv) return fromEnv;
  const fromSaved = normalizeLocale(sources.saved);
  if (fromSaved) return fromSaved;
  const fromSystem = normalizeLocale(sources.system);
  if (fromSystem) return fromSystem;
  return DEFAULT_LOCALE;
}

export function resolvePreferredLocale(sources: LocaleSources): Locale {
  const effective = resolveEffectiveLocale(sources);
  return effective === PSEUDO_LOCALE
    ? (normalizeLocale(sources.saved) ?? normalizeLocale(sources.system) ?? DEFAULT_LOCALE)
    : effective;
}
