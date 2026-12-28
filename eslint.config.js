import js from '@eslint/js';
import globals from 'globals';
export default [
  {
    ignores: [
      'dist*/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
      '.site-release/**',
      'artifacts/**',
      'release/**',
    ],
  },
  js.configs.recommended,
  {
    // The simulation must run without a browser, so it gets no browser globals.
    files: ['src/core/**/*.js'],
    languageOptions: { globals: {} },
  },
  {
    files: ['src/app/**/*.js', 'src/view/**/*.js', 'tests/browser/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
        __LINK__: 'readonly',
        __OFFLINE__: 'readonly',
        __TEST__: 'readonly',
        __VERSION__: 'readonly',
      },
    },
  },
  {
    files: [
      'scripts/**/*.mjs',
      'tools/**/*.mjs',
      'tests/**/*.mjs',
      'desktop/**/*.{js,cjs,mjs}',
      '*.js',
    ],
    languageOptions: { globals: globals.node },
  },
  {
    // Part of this runs inside the page it is photographing.
    files: ['tools/film.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
];
