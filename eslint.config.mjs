import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import nextVitals from 'eslint-config-next/core-web-vitals';
import reactHooks from 'eslint-plugin-react-hooks';

// A count without rows ({ head: true }) goes out as HEAD. The database API (PostgREST before v14.15) closes the connection
// after each one without saying so, and the next save the gateway sends on it fails with a 502.
const noHeadCount = {
  selector: 'CallExpression[callee.property.name=/^(select|rpc)$/] > ObjectExpression > Property:matches([key.name="head"], [key.value="head"])',
  message: "Count with .select('id', { count: 'exact' }).limit(1): a HEAD count can make the next save fail with a 502.",
};

const analyticsWrapperOnly = {
  group: ['posthog-js', 'posthog-js/*', 'posthog-react-native', 'posthog-react-native/*'],
  message: 'Use @/lib/analytics/client instead.',
};

// expo-router's own useFocusEffect never runs on a screen that a guard shows in place of a closed one (expo/expo issue
// 55445). The shared hook wraps it and covers that case.
const focusHookMessage = 'Use useFocusEffect from @/lib/use-focus-effect: the router\'s own misses a screen that a guard opens.';
const routerFocusHook = [
  { name: 'expo-router', importNames: ['useFocusEffect'], message: focusHookMessage },
  // The same hook under its other names: the copy of React Navigation that the router ships, and React Navigation itself.
  { name: 'expo-router/react-navigation', importNames: ['useFocusEffect'], message: focusHookMessage },
  { name: '@react-navigation/native', importNames: ['useFocusEffect'], message: focusHookMessage },
];

export default tseslint.config(
  {
    ignores: [
      '**/database.types.ts',
      '**/.next/**',
      '**/.expo/**',
      '**/ios/**',
      '**/android/**',
      '**/dist/**',
      '**/.turbo/**',
      // Local capture tooling (README there): runs through tsx against apps/web, not part of the scripts project.
      'scripts/marketing-shots/**',
      '**/node_modules/**',
      '.superpowers/**',
      '**/.open-next/**',
      '**/.wrangler/**',
      '**/playwright-report/**',
      '**/test-results/**',
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.mjs'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  ...nextVitals.map((c) => ({ ...c, files: ['apps/web/**/*.{js,jsx,ts,tsx}', 'apps/admin/**/*.{js,jsx,ts,tsx}'] })),
  {
    // The phone app: hooks in the same order on every render (web and admin get this from next above). A hook after an
    // early return crashed Delete meal (#658): "Rendered fewer hooks than expected".
    files: ['apps/mobile/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error' },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    // Expo config plugins (and apple-targets target configs, and the release scripts' Node helpers) are plain
    // CommonJS that Node loads with require().
    files: ['apps/mobile/plugins/**/*.js', 'apps/mobile/targets/**/*.js', 'apps/mobile/scripts/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: { module: 'writable', require: 'readonly', __dirname: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    rules: { 'no-restricted-syntax': ['error', noHeadCount] },
  },
  {
    // Analytics goes through one wrapper per app, which strips anything personal before it leaves.
    files: ['apps/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/lib/analytics/**', 'apps/mobile/src/lib/analytics/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [analyticsWrapperOnly] },
      ],
    },
  },
  {
    // The phone app's screens take useFocusEffect from one place. Remove this block and `routerFocusHook` together with
    // apps/mobile/src/lib/use-focus-effect.ts once expo-router has the fix (https://github.com/expo/expo/pull/55455).
    files: ['apps/mobile/**/*.{ts,tsx}'],
    ignores: ['apps/mobile/src/lib/use-focus-effect.ts', 'apps/mobile/src/lib/analytics/**'],
    rules: {
      // analyticsWrapperOnly repeated: this block replaces the one above for the phone app
      'no-restricted-imports': ['error', { paths: routerFocusHook, patterns: [analyticsWrapperOnly] }],
    },
  },
  {
    // The analytics wrapper is the one place that may import posthog, so it is left out of the block above; the focus
    // rule holds there too.
    files: ['apps/mobile/src/lib/analytics/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { paths: routerFocusHook }] },
  },
  {
    // Every on-screen error goes through ErrorText, which carries a code from the shared error list.
    files: ['apps/web/**/*.{ts,tsx}', 'apps/mobile/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/components/ui/text-field.tsx', 'apps/mobile/src/components/ui/text-field.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        noHeadCount, // repeated: this block replaces the one above for the website and the phone app
        // Any spelling: role="alert", role={'alert'}, role={`alert`}, role={bad ? 'alert' : undefined}.
        { selector: "JSXAttribute[name.name=/^(role|accessibilityRole)$/] Literal[value='alert']", message: 'Use ErrorText with a code' },
        { selector: "JSXAttribute[name.name=/^(role|accessibilityRole)$/] TemplateElement[value.raw='alert']", message: 'Use ErrorText with a code' },
      ],
    },
  },
);
