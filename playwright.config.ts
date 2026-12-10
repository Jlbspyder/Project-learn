import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    actionTimeout: 15000,
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
      ],
    },
  },
  webServer: [
    {
      command: 'node node_modules/tsx/dist/cli.mjs scripts/e2e-server.ts',
      url: 'http://127.0.0.1:3002/api/auth/me',
      timeout: 180_000,
      reuseExistingServer: process.env.E2E_REUSE_SERVERS === 'true',
    },
    {
      command:
        'node node_modules/vite/bin/vite.js --host localhost --port 5174 --strictPort --bypass-lock',
      env: { API_TARGET: 'http://127.0.0.1:3002' },
      url: 'http://localhost:5174',
      timeout: 30_000,
      reuseExistingServer: process.env.E2E_REUSE_SERVERS === 'true',
    },
  ],
})
