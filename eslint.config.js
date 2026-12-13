import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// Lints what the type checker does not: the rules of hooks, and effect dependencies. Each deliberate exception is
// marked where it is made. The dependency findings that predate this config are warnings, held at their count by
// `npm run lint` (--max-warnings); lower the count as they are fixed.
export default tseslint.config(
  { ignores: ['.cache/**', 'dist/**', 'artifacts/**', 'test-results/**', 'playwright-report/**', 'node_modules/**'] },
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { 'react-hooks': reactHooks },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
);
