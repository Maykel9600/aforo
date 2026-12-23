import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.turbo/**',
      '**/node_modules/**',
      '**/test-results/**',
      '**/playwright-report/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // El dominio es TypeScript puro: ni framework, ni ORM, ni driver.
    files: ['**/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(@nestjs/|drizzle-orm|pg$|pg-boss$|ioredis$|fastify$|@aforo/db)',
              message: 'El dominio no depende de infraestructura.',
            },
            {
              regex: '/(infrastructure|http)/',
              message: 'El dominio no depende de capas externas.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Los objetos de three.js se modifican en cada fotograma: así funciona la librería.
    files: ['apps/web/src/scene/**/*.tsx'],
    rules: { 'react-hooks/immutability': 'off' },
  },
  { files: ['**/*.{js,mjs}'], languageOptions: { globals: globals.node } },
  {
    files: ['infra/k6/*.js'],
    languageOptions: { globals: { open: 'readonly', __ENV: 'readonly', __ITER: 'readonly' } },
  },
);
