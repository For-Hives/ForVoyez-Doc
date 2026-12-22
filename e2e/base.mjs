import { test as base, expect } from '@playwright/test'

export { expect }

export const test = base.extend({
	// Umami answers an empty script: an outage of that host must not block a merge
	page: async ({ page }, provide) => {
		await page.route('https://umami.wadefade.fr/**', route =>
			route.fulfill({ contentType: 'text/javascript', body: '' })
		)
		await provide(page)
	},
})

// The search button only gets the name of its modifier key in an effect
// (src/components/Search.jsx): before that, a click would be lost. Hidden on
// mobile, but its text is there.
export async function hydrated(page) {
	await expect(page.locator('kbd > kbd').first()).toHaveText(/Ctrl|⌘/)
}
