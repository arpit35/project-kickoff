// The unit, component and guard tests. Kept apart from vite.config.ts, so that the app's build holds nothing of the
// tests, and the tests do without the React Compiler, which costs seconds and proves nothing here.
//
// Expects the packages vitest, @vitest/coverage-v8, jsdom, @testing-library/react and @testing-library/jest-dom, and the
// scripts "test": "vitest run" and "test:coverage": "vitest run --coverage".
import { resolve } from 'node:path'

import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    restoreMocks: true,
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
})
