import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import prettierConfig from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'coverage/',
      'test-results/',
      'playwright-report/',
      // Committed reference material (spec, plans, saved art references).
      'docs/',
    ],
  },
  js.configs.recommended,
  {
    // Node-run tooling (asset generators etc.): needs Node globals for
    // no-undef (Buffer, console, process, ...).
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      // Browser globals too: page.evaluate callbacks run in the page.
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // TypeScript handles this; the ESLint rule double-reports and misfires on types.
      'no-undef': 'off',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports' },
      ],
    },
  },
  prettierConfig,
);
