const REPORT_ARG = /\.(rdlc|rdl)$/i;

export function findRdlcArg(argv: readonly string[]): string | null {
  return argv.find((arg) => REPORT_ARG.test(arg)) ?? null;
}
