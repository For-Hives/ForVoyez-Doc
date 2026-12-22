// Browser tests of the built site (e2e/). Run after `pnpm build` with
// `pnpm test:e2e`. The first time: `pnpm exec playwright install chromium`.
import { defineConfig } from '@playwright/test'

const port = Number(process.env.E2E_PORT) || 3217
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
	testDir: 'e2e',
	testMatch: '*.spec.mjs',
	fullyParallel: true,
	forbidOnly: Boolean(process.env.CI),
	workers: 2,
	retries: process.env.CI ? 1 : 0,
	reporter: 'list',
	expect: { timeout: 10_000 },
	use: { baseURL, browserName: 'chromium' },
	projects: [
		{ name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
		{
			name: 'mobile',
			use: {
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true,
			},
		},
	],
	webServer: {
		command: `pnpm start -p ${port} -H 127.0.0.1`,
		url: `${baseURL}/api/health`,
		reuseExistingServer: false,
	},
})
