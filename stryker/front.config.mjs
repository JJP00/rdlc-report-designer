// @ts-check
import { defineMutationConfig } from './base.mjs';

export default defineMutationConfig('front', 'apps/front/vite.config.ts', [
  'apps/front/src/lib/**/*.{ts,tsx}',
]);
