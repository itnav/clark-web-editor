/**
 * Prettier の設定。JSDoc コメントも prettier-plugin-jsdoc で整える。
 *
 * @type {import('prettier').Config}
 */
export default {
  plugins: ['prettier-plugin-jsdoc'],
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  trailingComma: 'all',
  htmlWhitespaceSensitivity: 'ignore',
  tsdoc: true,
  jsdocPrintWidth: Infinity,
  jsdocSeparateTagGroups: true,
  jsdocSeparateReturnsFromParam: false,
  jsdocPreferCodeFences: true,
  jsdocVerticalAlignment: true,
  jsdocCapitalizeDescription: false,
  jsdocCommentLineStrategy: 'keep',
  jsdocKeepUnParseAbleExampleIndent: true,
};
