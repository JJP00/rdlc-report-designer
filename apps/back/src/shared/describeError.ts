import { createTranslator, createTranslatorFor, translateError } from '@rdlc-designer/i18n';
import type { DomainError } from './domainError.js';

export function describeError(error: DomainError, locale = 'en'): string {
  const t = createTranslatorFor(locale);
  return (
    translateError(t, error, error.params as Record<string, string | number> | undefined) ??
    createTranslator('en').tUnsafe(`errors.fallback.${error.code}`) ??
    error.code
  );
}
