// The unit, component and guard tests. They are built with vite.config.ts, so with the plugins of the app and with the
// React Compiler. Without it a component can pass every test and be broken in the app: the compiler keeps values from one
// drawing to the next, and code that changes such a value in place is only wrong once the compiler has been over it.
//
// A guard or a unit test reads files and calls functions, so it gets Node's environment: making a page for each file takes
// most of the time of a small run. One that needs a page all the same has `// @vitest-environment jsdom` as its first line.
//
// Expects vite.config.ts to export an object, the packages vitest, @vitest/coverage-v8, jsdom, @testing-library/react and
// @testing-library/jest-dom, and the scripts "test": "vitest run" and "test:coverage": "vitest run --coverage".
import { defineConfig, mergeConfig } from 'vitest/config'

import { UNIT } from './limits.ts'
import app from './vite.config.ts'

const WITHOUT_A_PAGE = 'tests/{unit,guards}/**/*.test.ts'

export default mergeConfig(
  app,
  defineConfig({
    test: {
      projects: [
        { extends: true, test: { name: 'node', environment: 'node', include: [WITHOUT_A_PAGE] } },
        {
          extends: true,
          test: {
            name: 'page',
            environment: 'jsdom',
            include: ['tests/**/*.test.{ts,tsx}'],
            exclude: [WITHOUT_A_PAGE],
          },
        },
      ],
      setupFiles: ['./tests/setup.ts'],
      restoreMocks: true,
      testTimeout: UNIT.test,
      hookTimeout: UNIT.test,
      expect: { poll: { timeout: UNIT.wait } },
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html', 'lcov'],
        include: ['src/**/*.{ts,tsx}'],
        // Each line with its reason. What jsdom cannot run (a canvas, real layout) belongs to a browser test, named here.
        exclude: [
          'src/components/ui/**', // shadcn's own: its use is tested, not its inside
          'src/**/*.d.ts',
          'src/main.tsx', // starts the app; every browser test does that
        ],
        // The limit is `verify.coverage` in delivery.config.json. The checks and CI hand it over, so it stands nowhere else.
      },
    },
  }),
)
