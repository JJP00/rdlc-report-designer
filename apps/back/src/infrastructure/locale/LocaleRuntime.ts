import type { LocaleResult } from '@rdlc-designer/contracts';
import {
  createTranslator,
  LOCALES,
  resolveEffectiveLocale,
  resolvePreferredLocale,
  type Locale,
  type Translator,
} from '@rdlc-designer/i18n';
import type { LocalePreferencePort } from '../../application/ports/out/LocalePreferencePort.js';

export class LocaleRuntime {
  private saved: string | null = null;
  private current: Translator;

  constructor(
    private readonly preference: LocalePreferencePort,
    private readonly env: string | undefined,
    private readonly system: string,
  ) {
    this.current = this.create();
  }

  async init(): Promise<void> {
    this.saved = await this.preference.read();
    this.current = this.create();
  }

  get translator(): Translator {
    return this.current;
  }

  get locale(): string {
    return this.current.locale;
  }

  snapshot(): LocaleResult {
    return {
      ok: true,
      locale: this.locale,
      preferred: resolvePreferredLocale({ env: this.env, saved: this.saved, system: this.system }),
      system: this.system,
      locales: [...LOCALES],
    };
  }

  async set(locale: Locale): Promise<LocaleResult> {
    this.saved = locale;
    await this.preference.write(locale);
    this.current = this.create();
    return this.snapshot();
  }

  private create(): Translator {
    return createTranslator(
      resolveEffectiveLocale({ env: this.env, saved: this.saved, system: this.system }),
    );
  }
}
