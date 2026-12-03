import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // ADR-000 TAC-03: domain code is pure and framework independent.
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@/server/*', '@/app/*', '@/components/*', '**/server/**', '**/app/**'], message: 'src/domain must not import I/O or UI modules.' },
            { group: ['next', 'next/*', 'ai', 'ai/*', '@ai-sdk/*', '@openrouter/*', 'node:*', 'fs', 'path'], message: 'src/domain must stay pure (no framework, SDK or Node I/O).' },
          ],
        },
      ],
    },
  },
  globalIgnores(['.next/**', 'out/**', 'build/**', 'coverage/**', 'test/.tmp/**', 'playwright-report/**', 'test-results/**', 'next-env.d.ts']),
]);

export default eslintConfig;
