import { translateError, type MessageParams, type Translator } from '@rdlc-designer/i18n';

export interface ApiErrorLike {
  code?: string;
  reason?: string;
  params?: MessageParams;
  message?: string;
  data?: unknown;
}

export function apiErrorMessage(
  result: ApiErrorLike,
  translator: Translator,
  fallback: string,
): string {
  const byReason = translateError(translator, { reason: result.reason }, result.params);
  const byCode = translateError(translator, { code: result.code });
  const fromApi = result.message?.trim();
  const message = byReason ?? (fromApi || byCode || fallback);
  const details = errorDetails(result.data);
  if (details.length === 0) return message;
  return [message, ...details.map((detail) => `• ${detail}`)].join('\n');
}

function errorDetails(data: unknown): string[] {
  if (!Array.isArray(data)) return [];
  return data.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function hasErrorDetails(message: string): boolean {
  return message.includes('\n');
}

export function isPersistentErrorCode(code: string): boolean {
  return code === 'E_UNSUPPORTED_SCHEMA' || code === 'E_CONFLICT' || code === 'E_IO';
}
