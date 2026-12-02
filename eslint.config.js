// @ts-check
// ---------------------------------------------------------------------------
// ESLint config - birthday-planner (Angular 22 + Azure Functions)
//
// Based on the StudentHub config (same rules, same structure). This repo starts
// with no debt, so every rule StudentHub kept at "warn" because of existing
// violations is an "error" here. The build and CI block on any violation.
//
//   "error" -> enforced everywhere.
//   "off"   -> deliberately not enforced. Every one is annotated with why.
//
// Prettier owns layout (.prettierrc.json); ESLint has no layout rules.
// Run with: npm run lint
// ---------------------------------------------------------------------------
const { defineConfig } = require('eslint/config');
const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

/**
 * TypeScript and core JS rules shared by the app and the API.
 * @type {import('eslint').Linter.RulesRecord}
 */
const sharedTsRules = {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-unused-vars': [
    'error', // prefix with _ to intentionally ignore
    {
      args: 'after-used',
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrorsIgnorePattern: '^_',
    },
  ],
  '@typescript-eslint/no-inferrable-types': 'error',
  '@typescript-eslint/no-non-null-assertion': 'error', // `x!` hides real nulls
  '@typescript-eslint/no-unused-expressions': 'error',
  '@typescript-eslint/no-this-alias': 'error', // use arrow functions
  '@typescript-eslint/ban-ts-comment': 'error',
  '@typescript-eslint/no-wrapper-object-types': 'error',
  '@typescript-eslint/no-require-imports': 'error',
  '@typescript-eslint/no-non-null-asserted-optional-chain': 'error',
  '@typescript-eslint/no-duplicate-enum-values': 'error',
  '@typescript-eslint/no-unsafe-function-type': 'error',
  // Types come in their own `import type { … }` line. The editor's import sorter (sortOnBeforeSave) mangles
  // inline specifiers: `{ apiErrorBody, type ApiErrorCode }` once became `{ ApiErrorCode, apiErrorBody, type }`.
  '@typescript-eslint/consistent-type-imports': [
    'error',
    { prefer: 'type-imports', fixStyle: 'separate-type-imports', disallowTypeAnnotations: false },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: 'ImportSpecifier[importKind="type"]',
      message: 'Use a separate `import type { … }` line: the import sorter breaks inline `type` specifiers.',
    },
    {
      selector: 'ExportSpecifier[exportKind="type"]',
      message: 'Use a separate `export type { … }` line: the import sorter breaks inline `type` specifiers.',
    },
  ],

  // Low value - TS infers return types, and hand-written ones go stale.
  // Type the public API, not every arrow function.
  '@typescript-eslint/explicit-function-return-type': 'off',
  // Purely cosmetic (T[] vs Array<T>).
  '@typescript-eslint/array-type': 'off',

  // Core JS hygiene
  'no-debugger': 'error', // must never reach a build
  eqeqeq: ['error', 'smart'],
  curly: ['error', 'all'],
  'prefer-const': 'error',
  'no-var': 'error',
  'no-console': ['error', { allow: ['warn', 'error'] }],
  'no-empty': ['error', { allowEmptyCatch: true }],
};

module.exports = defineConfig(
  {
    ignores: ['dist/**/*', 'api/dist/**/*', 'coverage/**/*', '.angular/**/*', '.claude/**/*', 'docs/**/*'],
  },

  // =====================================================================
  // App - TypeScript (src/ and the shared contract it compiles)
  // =====================================================================
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: ['tsconfig.app.json', 'tsconfig.spec.json'],
        tsconfigRootDir: __dirname,
      },
    },
    extends: [eslint.configs.recommended, tseslint.configs.recommended, angular.configs.tsRecommended],
    processor: angular.processInlineTemplates,
    rules: {
      ...sharedTsRules,

      // -----------------------------------------------------------------
      // Angular - correctness
      // -----------------------------------------------------------------
      '@angular-eslint/contextual-decorator': 'error',
      '@angular-eslint/no-attribute-decorator': 'error',
      '@angular-eslint/no-input-prefix': 'error',
      '@angular-eslint/no-pipe-impure': 'error',
      '@angular-eslint/no-queries-metadata-property': 'error',
      '@angular-eslint/require-lifecycle-on-prototype': 'error',
      '@angular-eslint/directive-class-suffix': 'error',
      // Inherited as "error" from @angular-eslint/recommended: contextual-lifecycle,
      // no-input-rename, no-inputs-metadata-property, no-output-native,
      // no-output-rename, no-outputs-metadata-property, prefer-inject,
      // use-lifecycle-interface.
      '@angular-eslint/no-empty-lifecycle-method': 'error',
      '@angular-eslint/no-output-on-prefix': 'error',
      '@angular-eslint/prefer-standalone': 'error',
      '@angular-eslint/use-pipe-transform-interface': 'error',

      // -----------------------------------------------------------------
      // Angular - naming and file structure
      // -----------------------------------------------------------------
      '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
      '@angular-eslint/directive-selector': ['error', { type: 'attribute', prefix: 'app', style: 'camelCase' }],
      '@angular-eslint/pipe-prefix': ['error', { prefixes: ['app'] }],
      '@angular-eslint/relative-url-prefix': 'error', // ./x.html, not x.html
      '@angular-eslint/consistent-component-styles': 'error', // styleUrl vs styleUrls
      '@angular-eslint/component-max-inline-declarations': 'error',
      '@angular-eslint/use-component-view-encapsulation': 'error', // no ViewEncapsulation.None
      '@angular-eslint/sort-lifecycle-methods': 'error',

      // -----------------------------------------------------------------
      // Angular - modern APIs (signals, output(), lifecycle hygiene)
      // -----------------------------------------------------------------
      '@angular-eslint/no-uncalled-signals': 'error', // `if (sig)` is always true
      '@angular-eslint/prefer-signals': 'error',
      '@angular-eslint/prefer-output-readonly': 'error',
      '@angular-eslint/prefer-output-emitter-ref': 'error',
      '@angular-eslint/no-async-lifecycle-method': 'error', // async ngOnInit is never awaited
      '@angular-eslint/no-lifecycle-call': 'error',
      '@angular-eslint/no-duplicates-in-metadata-arrays': 'error',

      // -----------------------------------------------------------------
      // Angular - deliberately off
      // -----------------------------------------------------------------
      // Angular 22 components are OnPush by default; restating it adds noise.
      '@angular-eslint/prefer-on-push-component-change-detection': 'off',
      // Services use @Service() (Angular 22), not @Injectable({ providedIn }).
      '@angular-eslint/use-injectable-provided-in': 'off',
      // Angular 20+ naming drops the Component suffix (`Dashboard`, not `DashboardComponent`).
      '@angular-eslint/component-class-suffix': 'off',
      // Cosmetic ordering of decorator metadata keys; churn without benefit.
      '@angular-eslint/sort-keys-in-type-decorator': 'off',
      // forwardRef has legitimate uses (circular DI, NG_VALUE_ACCESSOR).
      '@angular-eslint/no-forward-ref': 'off',
    },
  },

  // =====================================================================
  // API - TypeScript (Azure Functions + the shared contract)
  // =====================================================================
  {
    files: ['api/src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: ['api/tsconfig.json'],
        tsconfigRootDir: __dirname,
      },
    },
    extends: [eslint.configs.recommended, tseslint.configs.recommended],
    rules: sharedTsRules,
  },

  // =====================================================================
  // Angular templates
  // =====================================================================
  {
    files: ['src/**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/no-empty-control-flow': 'error',
      '@angular-eslint/template/no-nested-tags': 'error',
      '@angular-eslint/template/no-positive-tabindex': 'error',
      '@angular-eslint/template/prefer-at-empty': 'error',
      '@angular-eslint/template/no-any': 'error',
      // Inherited at "error": banana-in-box, eqeqeq, no-negated-async, alt-text,
      // elements-content, valid-aria, role-has-required-aria, table-scope,
      // no-autofocus, no-distracting-elements, mouse-events-have-key-events.
      '@angular-eslint/template/click-events-have-key-events': 'error',
      '@angular-eslint/template/interactive-supports-focus': 'error',
      '@angular-eslint/template/label-has-associated-control': 'error',

      // Correctness / quality
      '@angular-eslint/template/no-duplicate-attributes': 'error', // a repeated (event) silently wins
      '@angular-eslint/template/button-has-type': 'error', // an untyped <button> submits its form
      // style="" fights the CSP: use a class. Bound values ([style.flex]) are
      // allowed only for data-driven sizes (chart and timeline proportions).
      '@angular-eslint/template/no-inline-styles': ['error', { allowBindToStyle: true }],
      '@angular-eslint/template/conditional-complexity': 'error',

      // Modernization
      '@angular-eslint/template/prefer-control-flow': 'error',
      '@angular-eslint/template/prefer-self-closing-tags': 'error',
      '@angular-eslint/template/prefer-contextual-for-variables': 'error',
      '@angular-eslint/template/prefer-template-literal': 'error',
      '@angular-eslint/template/prefer-static-string-properties': 'error',
      '@angular-eslint/template/no-interpolation-in-attributes': 'error',
      '@angular-eslint/template/prefer-ngsrc': 'error',

      // Deliberately off
      // Signal reads are calls (`profile()`); this rule would flag every one.
      '@angular-eslint/template/no-call-expression': 'off',
      // Not a meaningful budget for small templates.
      '@angular-eslint/template/cyclomatic-complexity': 'off',
      // Cosmetic only, and Prettier already owns attribute layout.
      '@angular-eslint/template/attributes-order': 'off',
      // The app localizes at runtime through core/i18n, not Angular i18n.
      '@angular-eslint/template/i18n': 'off',
      // Superseded by @for (...; track ...), which makes track mandatory.
      '@angular-eslint/template/use-track-by-function': 'off',
    },
  },

  // =====================================================================
  // Tests - TypeScript program for the frontend specs (tests/) and the API specs (api/tests/)
  // =====================================================================
  {
    files: ['tests/**/*.ts'],
    languageOptions: { parserOptions: { project: ['tsconfig.spec.json'], tsconfigRootDir: __dirname } },
    extends: [eslint.configs.recommended, tseslint.configs.recommended],
    rules: sharedTsRules,
  },
  {
    files: ['api/tests/**/*.ts'],
    languageOptions: { parserOptions: { project: ['api/tsconfig.test.json'], tsconfigRootDir: __dirname } },
    extends: [eslint.configs.recommended, tseslint.configs.recommended],
    rules: sharedTsRules,
  },

  // =====================================================================
  // Tests - relaxed rules
  // =====================================================================
  {
    files: ['tests/**/*.ts', 'api/tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@angular-eslint/component-selector': 'off',
      '@angular-eslint/component-max-inline-declarations': 'off',
      'no-console': 'off',
    },
  }
);
