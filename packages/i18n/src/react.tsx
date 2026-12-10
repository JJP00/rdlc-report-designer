import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { LOCALES, normalizeLocale, type Locale } from './locale.js';
import { createTranslatorFor, type Translator } from './translate.js';

export interface I18nContextValue {
  locale: string;
  preference: Locale;
  locales: readonly Locale[];
  t: Translator['t'];
  translator: Translator;
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps {
  initialLocale: string;
  initialPreference: Locale;
  persist?: (locale: Locale) => void | Promise<void>;
  children: ReactNode;
}

export function I18nProvider({
  initialLocale,
  initialPreference,
  persist,
  children,
}: I18nProviderProps): ReactNode {
  const [state, setState] = useState({ locale: initialLocale, preference: initialPreference });
  const translator = useMemo(() => createTranslatorFor(state.locale), [state.locale]);

  useEffect(() => {
    document.documentElement.lang = normalizeLocale(state.locale) ?? 'en';
  }, [state.locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setState({ locale: next, preference: next });
      void persist?.(next);
    },
    [persist],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale: state.locale,
      preference: state.preference,
      locales: LOCALES,
      t: translator.t,
      translator,
      setLocale,
    }),
    [state, translator, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function useI18nContext(): I18nContextValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('Los hooks de i18n requieren <I18nProvider>');
  return value;
}

export function useT(): Translator['t'] {
  return useI18nContext().t;
}

export function useTranslator(): Translator {
  return useI18nContext().translator;
}

export function useLocale(): {
  locale: Locale;
  locales: readonly Locale[];
  setLocale: (locale: Locale) => void;
} {
  const { preference, locales, setLocale } = useI18nContext();
  return { locale: preference, locales, setLocale };
}
