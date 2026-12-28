import { defineConfig } from '@playwright/test';
// Browser tests run against the test build, which exposes the running app.
export default defineConfig({
  testDir: 'tests/browser',
  workers: 1,
  timeout: 180000,
  expect: { timeout: 30000 },
  use: {
    baseURL: 'http://127.0.0.1:8123',
    screenshot: 'only-on-failure',
    // Tests draw in software, so the picture is kept small. The layout is not.
    deviceScaleFactor: 0.4,
    // The page has a strict content policy; the test helpers evaluate code in it.
    bypassCSP: true,
    serviceWorkers: 'block',
    launchOptions: {
      // Set CHROME_PATH to use a browser that is already on the machine.
      executablePath: process.env.CHROME_PATH || undefined,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    },
  },
  webServer: {
    command: 'node scripts/serve.mjs dist-test 8123',
    url: 'http://127.0.0.1:8123',
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    {
      name: 'phone',
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'phone-sideways',
      // Only what turning the phone can change; the rest is covered above.
      grep: /fits the window|share a screen|turning the phone/,
      use: {
        viewport: { width: 844, height: 390 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
