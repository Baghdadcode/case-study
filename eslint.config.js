// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

// Type-aware linting: rules like no-floating-promises need the TypeScript program, which
// typescript-eslint gets from tsconfig.json via the project service.
// Formatting is Prettier's job; eslint-config-prettier turns off the rules that would clash.
export default tseslint.config(
  { ignores: ['dist/', 'dist-lambda/', 'coverage/', 'node_modules/', 'demo/'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Unawaited promises and promises passed where a callback is expected are the classic
      // Express bugs: an unhandled rejection, or a response that is never sent.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
    },
  },
  {
    files: ['tests/**/*.ts'],
    rules: {
      // supertest types res.body as any; the tests assert its shape with expect() instead.
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      // Repository fakes are async on purpose: they mirror the real async signatures.
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // Plain JS files (this config, scripts/vitest.mjs) are not part of the TS program.
    files: ['**/*.js', '**/*.mjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
  prettier,
);
