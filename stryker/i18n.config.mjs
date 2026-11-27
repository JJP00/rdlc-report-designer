// @ts-check
import { defineMutationConfig } from './base.mjs';

export default defineMutationConfig('i18n', 'packages/i18n/vitest.config.ts', [
  'packages/i18n/src/**/*.{ts,tsx}',
  // Los catálogos son datos de traducción: mutarlos solo genera ruido.
  '!packages/i18n/src/catalogs/**',
]);
