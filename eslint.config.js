import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'src/wasm/generated/**',
      'src-tauri/target/**',
      'rust/target/**',
      'public/**',
      '**/*.js',
      '**/*.mjs',
      '**/*.cjs',
    ],
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      ...tsPlugin.configs.recommended.rules,
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      'no-eval': 'error',
    },
  },
  {
    // Rikyu Builder knows no one language: it reaches its formulas' language
    // only through the guest it is handed (src/rikyu-builder/guest-language.ts),
    // and imports nothing of the Ajisai editor (src/gui/) or the platform,
    // so that it can stand apart from Ajisai and host others.
    files: ['src/rikyu-builder/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/wasm-interpreter-types', '**/wasm/**', '**/workers/**', '**/ajisai-guest', '**/guests/**', 'wasmoon', '**/gui/**', '**/platform/**'],
              message: 'Rikyu Builder reaches a formula language only through the GuestLanguage it is handed, and the Ajisai editor and the platform only through what src/gui/gui-application.ts hands it.',
            },
          ],
        },
      ],
    },
  },
];
