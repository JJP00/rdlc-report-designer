// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/coverage/**',
      '**/.stryker-tmp/**',
      'reports/**',
      '**/.turbo/**',
      'apps/back/release/**',
      'apps/back/test-results/**',
      'apps/back/playwright-report/**',
      'fixtures/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: [
      'apps/back/scripts/bench.mjs',
      'apps/back/scripts/zoom-memory.mjs',
      'apps/back/scripts/measure-memory.mjs',
      'apps/back/scripts/readme-media.mjs',
      'apps/back/scripts/readme-media/**/*.mjs',
      'apps/back/tmp-*.mjs',
    ],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    files: ['apps/front/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
);
