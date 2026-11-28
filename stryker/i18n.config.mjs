// @ts-check
import { defineMutationConfig } from './base.mjs';

export default defineMutationConfig('i18n', 'packages/i18n/vitest.config.ts', [
  'packages/i18n/src/**/*.{ts,tsx}',
  '!packages/i18n/src/catalogs/**',
]);
