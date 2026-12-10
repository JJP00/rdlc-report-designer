export const LOCALE_PREFERENCE_PORT = Symbol('LocalePreferencePort');

export interface LocalePreferencePort {
  read(): Promise<string | null>;
  write(locale: string): Promise<void>;
}
