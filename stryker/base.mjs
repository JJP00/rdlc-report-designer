// @ts-check
/**
 * Configuración común de StrykerJS (mutation testing).
 *
 * Stryker se lanza SIEMPRE desde la raíz del monorepo: copia el árbol a un
 * sandbox y los tests del back leen `fixtures/corpus/` (raíz) con rutas
 * relativas; lanzado desde `apps/back` esas rutas se romperían.
 *
 * @param {string} name identificador del objetivo (informes y caché)
 * @param {string} configFile config de Vitest del paquete
 * @param {string[]} mutate globs a mutar, relativos a la raíz
 * @returns {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export function defineMutationConfig(name, configFile, mutate) {
  return {
    packageManager: 'pnpm',
    // pnpm no permite autodetectar plugins: hay que declararlos.
    plugins: ['@stryker-mutator/vitest-runner'],
    testRunner: 'vitest',
    vitest: { configFile },
    mutate: [...mutate, '!**/*.spec.{ts,tsx}', '!**/*.test.{ts,tsx}', '!**/*.d.ts'],
    ignorePatterns: [
      'apps/back/release',
      'apps/back/test-results',
      'apps/back/playwright-report',
      '**/out',
      '!apps/back/src/application/ports/out',
      '**/dist',
      '**/coverage',
      '**/.turbo',
      'reports',
      // Sandboxes de los otros objetivos (Stryker solo excluye el suyo).
      '.stryker-tmp',
      'graphify-out',
      'docs',
      'tmp',
      '.claude',
      '.agents',
      '.opencode',
    ],
    tempDirName: `.stryker-tmp/${name}`,
    // Solo vuelve a probar los mutantes afectados por cambios (`--force` para todo).
    incremental: true,
    incrementalFile: `reports/mutation/${name}/incremental.json`,
    reporters: ['html', 'clear-text', 'progress'],
    htmlReporter: { fileName: `reports/mutation/${name}/index.html` },
    // `break: null`: informa, pero no falla el comando por puntuación baja.
    thresholds: { high: 80, low: 60, break: null },
  };
}
