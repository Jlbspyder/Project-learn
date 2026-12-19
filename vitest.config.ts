import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    env: { OBJECT_STORAGE: 'local' },
    include: ['server/tests/**/*.test.ts', 'client/src/**/*.test.tsx'],
    testTimeout: 30_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
})
