// What ESLint refuses in frontend/. The format is Prettier's business, so no rule here is about it.
//
// Expects the packages eslint, @eslint/js, typescript-eslint, eslint-plugin-react-hooks and eslint-plugin-react-refresh,
// and the script "lint": "eslint . --max-warnings=0". tests/guards/lint-rules.test.ts tries the rules below on bad
// samples, because a selector with a mistake in it finds nothing and is green for ever.
//
// A second block with the same rule replaces its list and adds nothing. So the lists are put together here, by name.
import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

// One raw colour is how a design starts to drift: `#ff5a34`, `rgb(…)`, `text-red-500`, `bg-white`, `bg-[tomato]`.
// What ESLint does not read, stylesheets and drawings, is looked through by tests/guards/tokens.test.ts.
const HUES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe'
const NAMED = `white|black|${HUES}|grey|brown|gold|silver|navy|maroon|aqua|magenta|beige|ivory|coral|tomato|crimson|salmon|khaki|tan`
const PAINTS =
  'bg|text|border|border-[xytrblse]|ring|ring-offset|outline|fill|stroke|shadow|inset-shadow|inset-ring|drop-shadow|decoration|divide|placeholder|caret|accent|from|via|to'
// A selector takes no `/` and no flag in its expression, hence the classes of characters.
const RAW = String.raw`/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|(^|[^\w-])(${PAINTS})-((${HUES})-\d\d\d?|white|black)($|[^\w-])|-\[(color:)?(${NAMED})\]/`
const PAINTED = String.raw`/^(color|fill|stroke|background|backgroundColor|border|border[A-Z][a-z]*Color|borderColor|outline|outlineColor|stopColor|floodColor|caretColor|accentColor|textDecorationColor)$/`
const colour = 'A raw colour. Take a token from src/index.css (docs/design/app-ui-rules.md, "Tokens only").'
const colours = [
  { selector: `Literal[value=${RAW}]`, message: colour },
  { selector: `TemplateElement[value.raw=${RAW}]`, message: colour },
  { selector: `Property[key.name=${PAINTED}] > Literal[value=/^(${NAMED})$/]`, message: colour },
  { selector: `JSXAttribute[name.name=${PAINTED}] Literal[value=/^(${NAMED})$/]`, message: colour },
]

const html =
  'Text as HTML runs the scripts in it. Render it as text, or through the one parser with a list of what it allows.'
const rawHtml = [
  { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: html },
  { selector: 'AssignmentExpression > MemberExpression.left[property.name=/^(inner|outer)HTML$/]', message: html },
]

const environment = {
  selector: 'MemberExpression[object.type="MetaProperty"][property.name="env"]',
  message: 'Read it in src/lib/env.ts, the one place with the defaults, and import it from there.',
}

// frontend/limits.ts says why. Each selector is tried in tests/guards/lint-rules.test.ts.
const LIMIT = String.raw`/^(timeout|testTimeout|hookTimeout|teardownTimeout|actionTimeout|navigationTimeout)$/`
const TESTS = '/^(it|test|describe|beforeAll|beforeEach|afterAll|afterEach)$/'
const NUMBER = 'Literal.arguments[raw=/^[0-9]/]'
const ownLimit =
  'A limit of its own says only how busy the computer is. Every test has the ones of limits.ts, which only a hang reaches.'
const pause =
  'A test waits for a state of the page or of the data, never for a time: that is too short on a busy computer and too long on every other.'
const limits = [
  {
    selector: 'CallExpression[callee.object.name="test"][callee.property.name=/^(slow|setTimeout)$/]',
    message: ownLimit,
  },
  { selector: 'CallExpression[callee.property.name=/^setDefault(Navigation)?Timeout$/]', message: ownLimit },
  { selector: `Property[key.name=${LIMIT}] > :matches(Literal, BinaryExpression).value`, message: ownLimit },
  { selector: `CallExpression[callee.name=${TESTS}] > ${NUMBER}`, message: ownLimit },
  {
    selector: `CallExpression[callee.object.name=${TESTS}][callee.property.name!="setTimeout"] > ${NUMBER}`,
    message: ownLimit,
  },
  { selector: `CallExpression[callee.callee.object.name=${TESTS}] > ${NUMBER}`, message: ownLimit },
  { selector: `CallExpression[callee.property.name=/^wait(For|Until)$/] > ${NUMBER}`, message: ownLimit },
  { selector: 'CallExpression[callee.property.name="waitForTimeout"]', message: pause },
  {
    selector:
      'CallExpression:matches([callee.name="setTimeout"], [callee.object.name=/^(window|globalThis)$/][callee.property.name="setTimeout"]):not([arguments.1.raw="0"])',
    message: pause,
  },
]

const outside = {
  regex: String.raw`^\.\./\.\./`,
  message: 'Import through @/. Two steps up can leave frontend/, and the image has only frontend/ and shared/.',
}
const clients = ['axios', 'ky', 'got', 'ofetch', 'superagent', 'openapi-fetch', 'openapi-react-query'].map((name) => ({
  name,
  message: 'The app has one API client, generated from the OpenAPI document. Import it from @/lib/api.',
}))
const request =
  'Call the API through its generated client in @/lib/api, so that the types hold the call to the contract.'

export default defineConfig([
  globalIgnores(['dist/', 'coverage/', 'playwright-report/', 'test-results/']),
  { files: ['**/*.{js,mjs,cjs}'], extends: [js.configs.recommended] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strict,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...colours, ...rawHtml, environment],
      'no-restricted-imports': ['error', { paths: clients, patterns: [outside] }],
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: request },
        { name: 'XMLHttpRequest', message: request },
      ],
    },
  },
  {
    files: ['src/lib/env.ts'],
    rules: { 'no-restricted-syntax': ['error', ...colours, ...rawHtml] },
  },
  {
    // The generated client, the runtime settings and uploads to a signed address have to start a request themselves.
    files: ['src/lib/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [outside] }],
      'no-restricted-globals': 'off',
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}', 'e2e/**/*.{ts,tsx}'],
    // What measures time keeps its own limits, and runs alone in a quiet step.
    ignores: ['tests/perf/**', 'e2e/perf/**'],
    rules: { 'no-restricted-syntax': ['error', ...limits] },
  },
  {
    // Quick reload while developing needs files that export components alone. shadcn's do not, and tests have no use for it.
    files: ['src/components/ui/**', 'tests/**', 'e2e/**'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])
