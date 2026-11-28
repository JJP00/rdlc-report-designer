export function appEnv(): Record<string, string> {
  return { ...process.env, RDLC_LOCALE: 'es' } as Record<string, string>;
}
