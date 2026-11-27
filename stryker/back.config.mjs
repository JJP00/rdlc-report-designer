// @ts-check
import { defineMutationConfig } from './base.mjs';

export default defineMutationConfig('back', 'apps/back/vitest.config.ts', [
  'apps/back/src/domain/**/*.ts',
]);
