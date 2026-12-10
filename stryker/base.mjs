// @ts-check
export function defineMutationConfig(name, configFile, mutate) {
  return {
    packageManager: 'pnpm',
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
      '.stryker-tmp',
      'graphify-out',
      'docs',
      'tmp',
      '.claude',
      '.agents',
      '.opencode',
    ],
    tempDirName: `.stryker-tmp/${name}`,
    incremental: true,
    incrementalFile: `reports/mutation/${name}/incremental.json`,
    reporters: ['html', 'clear-text', 'progress'],
    htmlReporter: { fileName: `reports/mutation/${name}/index.html` },
    thresholds: { high: 80, low: 60, break: null },
  };
}
