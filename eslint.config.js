// v1.9.5 — ESLint for the game source, wired into CI.
//
// Deliberately narrow: this config is a bug net, not a style police. A 26k-line
// codebase with no lint history would drown in stylistic noise, and noise gets
// switched off (which is how `ignores` lists start). The rules kept here are the
// ones that have actually bitten this project: an undefined identifier in a hot
// file, an unreachable branch after an early return, a duplicated object key, a
// shadowed name in a big function, and a stray debugger.
//
// Formatting stays out of scope on purpose — there is no Prettier in this repo
// and re-indenting 152 modules would bury the real diff.

import js from '@eslint/js';
import globals from 'globals';

const bugRules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_' }],
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-dupe-class-members': 'error',
  'no-unreachable': 'error',
  'no-fallthrough': 'error',
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-unsafe-negation': 'error',
  'no-unsafe-optional-chaining': 'error',
  'no-constant-binary-expression': 'error',
  'no-debugger': 'error',
  'no-redeclare': 'error',
  'no-shadow-restricted-names': 'error',
  'no-async-promise-executor': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  'no-unsafe-finally': 'error',
  'require-atomic-updates': 'off',
  'no-empty': 'off',
  'no-console': 'off',
  'no-prototype-builtins': 'off',
};

export default [
  {
    ignores: [
      'dist/**',
      'android/**',
      'legacy/**',
      'node_modules/**',
      'public/**',
      'src/thirdParty/**/*min*',
      'review.html',
      // Static audit pages are HTML with an inline module; ESLint would parse them as JS.
      '**/*.html',
    ],
  },
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.worker,
        // Injected by vite.config.js `define` from version.json.
        __APP_VERSION__: 'readonly',
        __APP_BUILD__: 'readonly',
        // Node fallback used by the share-code helpers when btoa/atob are absent
        // (both call sites are guarded with `typeof btoa === 'function'`).
        Buffer: 'readonly',
      },
    },
    rules: {
      ...bugRules,
      // PlayerCard sanitises control characters on purpose; that is the regex's job.
      'no-control-regex': 'off',
    },
  },
  {
    // Viewmodel/arm files are owned by another agent and are not edited from this
    // branch, so their destructuring leftovers are not this branch's to fix.
    // Every other rule still applies to them.
    files: ['src/player/ViewArms.js', 'src/player/SkinViewArms.js', 'tools/viewmodel-render.mjs'],
    rules: { 'no-unused-vars': 'off' },
  },
  {
    files: ['test/**/*.js', 'test-support/**/*.js', 'tools/**/*.mjs', 'server/**/*.mjs', 'vite.config.js', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      ...bugRules,
      // Tests read source files as text and lean on dynamic imports; unused
      // imports there are common and harmless.
      'no-unused-vars': 'off',
    },
  },
  {
    // Browser-facing dev pages run in the page, not in Node.
    files: ['dev/**/*.js', 'tools/*.mjs'],
    languageOptions: { globals: { ...globals.browser } },
  },
];
