import js from '@eslint/js';
import jsdoc from 'eslint-plugin-jsdoc';
import perfectionist from 'eslint-plugin-perfectionist';
import unicorn from 'eslint-plugin-unicorn';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * ESLint の設定（このリポジトリだけで完結する）。
 *
 * - JavaScript・TypeScript の推奨ルール（型情報つき）
 * - Unicorn（書き方の統一）
 * - JSDoc（説明コメントの付け忘れ）
 * - import の並び順
 */
export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-single/**',
      '.cache/**',
      'node_modules/**',
      // Service Worker はビルドを通さずそのまま配るファイルで、型の前提（ServiceWorkerGlobalScope）が違うため対象外
      'public/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  unicorn.configs.recommended,
  {
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.es2025 },
      parserOptions: {
        projectService: { allowDefaultProject: ['*.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-undef': 'off',
      'no-empty': 'warn',
      'no-else-return': 'warn',
      'require-await': 'warn',
      'func-style': ['warn', 'declaration'],
      'arrow-body-style': ['warn', 'as-needed'],
      'prefer-arrow-callback': ['warn', { allowNamedFunctions: true }],
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { arguments: false, attributes: false } },
      ],
      '@typescript-eslint/no-unused-expressions': [
        'error',
        { allowShortCircuit: true, allowTernary: true },
      ],
      'unicorn/no-null': 'off',
      'unicorn/no-nested-ternary': 'off',
      'unicorn/no-typeof-undefined': 'off',
      'unicorn/prevent-abbreviations': 'off',
    },
  },
  {
    files: ['**/*.ts'],
    extends: [jsdoc.configs['flat/recommended-typescript']],
  },
  {
    files: ['**/*.js'],
    extends: [jsdoc.configs['flat/recommended']],
  },
  {
    rules: {
      'jsdoc/tag-lines': 'off',
      'jsdoc/require-jsdoc': [
        'warn',
        {
          require: { FunctionDeclaration: false },
          contexts: [
            'Program > VariableDeclaration',
            'Program > FunctionDeclaration',
            'Program > TSInterfaceDeclaration',
            'Program > TSTypeAliasDeclaration',
            'ExportNamedDeclaration:has(VariableDeclaration)',
            'ExportDefaultDeclaration',
          ],
        },
      ],
    },
  },
  {
    plugins: { perfectionist },
    rules: {
      'perfectionist/sort-imports': [
        'warn',
        { type: 'natural', newlinesBetween: 'never' },
      ],
      'perfectionist/sort-named-imports': [
        'warn',
        { type: 'natural', groupKind: 'values-first' },
      ],
    },
  },
);
