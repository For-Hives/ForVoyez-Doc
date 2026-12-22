// Every page opens in a browser, on desktop and mobile, without a console
// error, a failed request or a broken image. Its exact title, its links and
// its headers are checked without a browser by scripts/smoke.mjs.
import { pages } from '../scripts/pages.mjs'

import { expect, hydrated, test } from './base.mjs'

function watch(page) {
	const problems = []
	page.on('console', message => {
		if (message.type() === 'error') {
			problems.push(`console: ${message.text()} ${message.location().url}`)
		}
	})
	page.on('pageerror', error => {
		problems.push(`page error: ${error.message}`)
	})
	page.on('response', response => {
		if (response.status() >= 400) {
			problems.push(`${response.status()}: ${response.url()}`)
		}
	})
	page.on('requestfailed', request => {
		const reason = request.failure()?.errorText
		// a prefetch cancelled by the browser
		if (reason !== 'net::ERR_ABORTED') {
			problems.push(`${reason}: ${request.url()}`)
		}
	})
	return problems
}

// Scrolls to each visible image, since next/image loads them lazily
async function checkImages(page) {
	const images = await page.locator('img').filter({ visible: true }).all()
	// the logo at least
	expect(images.length).toBeGreaterThan(0)
	for (const image of images) {
		await image.scrollIntoViewIfNeeded()
		await expect
			.poll(
				() => image.evaluate(img => img.complete && img.naturalWidth > 0),
				`image ${await image.getAttribute('src')}`
			)
			.toBe(true)
	}
}

for (const { route } of pages) {
	test(`${route} opens without an error`, async ({ page }) => {
		const problems = watch(page)
		const response = await page.goto(route)
		expect(response.status()).toBe(200)
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
		await hydrated(page)
		await checkImages(page)
		await page.waitForLoadState('networkidle')
		expect(problems).toEqual([])
	})
}

test('an unknown path shows the 404 page', async ({ page, baseURL }) => {
	const problems = watch(page)
	const route = '/this-page-does-not-exist'
	const response = await page.goto(route)
	expect(response.status()).toBe(404)
	await expect(
		page.getByRole('heading', { level: 1, name: 'Page not found' })
	).toBeVisible()
	await hydrated(page)
	await checkImages(page)
	await page.waitForLoadState('networkidle')
	// the 404 of the page itself, as a response and in the console
	const url = baseURL + route
	const expected = problem =>
		problem === `404: ${url}` ||
		(problem.startsWith('console: Failed to load resource:') &&
			problem.endsWith(` ${url}`))
	expect(problems.filter(problem => !expected(problem))).toEqual([])
})
