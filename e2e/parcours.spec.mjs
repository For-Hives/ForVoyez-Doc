// What a visitor does on the site, on the built pages: search, mobile menu,
// code blocks, and the links to the app after a client-side navigation.
import { expect, hydrated, test } from './base.mjs'

async function openSearch(page, isMobile) {
	const dialog = page.getByRole('dialog')
	if (isMobile) {
		await page
			.getByRole('button', { name: 'Find something...' })
			.filter({ visible: true })
			.click()
		await expect(dialog).toBeVisible()
	} else {
		// the shortcut is listened to a moment after the hydration
		await expect(async () => {
			await page.keyboard.press('Control+k')
			await expect(dialog).toBeVisible({ timeout: 1000 })
		}).toPass()
	}
	return { dialog, input: dialog.locator('input') }
}

test.describe('search', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/introduction')
		await hydrated(page)
	})

	test('says when nothing is found', async ({ page, isMobile }) => {
		const { dialog, input } = await openSearch(page, isMobile)
		await input.fill('zzqxzzqx')
		await expect(dialog.getByText('Nothing found for')).toBeVisible()
	})

	// The anchors of the results (src/mdx/search.mjs) and the ids of the pages
	// (src/mdx/rehype.mjs) are computed apart: they must stay the same.
	test('opens a result on its section', async ({ page, isMobile }) => {
		const { dialog, input } = await openSearch(page, isMobile)
		const section = 'ForVoyez API Error Messages'
		await input.fill(section)
		await dialog.getByRole('option', { name: section }).click()
		await expect(page).toHaveURL(/\/error-codes#.+/)
		await expect(dialog).toHaveCount(0)
		const id = decodeURIComponent(new URL(page.url()).hash.slice(1))
		await expect(
			page.getByRole('heading', { level: 2, name: section })
		).toHaveAttribute('id', id)
	})

	test('is empty again after a click outside', async ({ page, isMobile }) => {
		const { dialog, input } = await openSearch(page, isMobile)
		await input.fill('pricing')
		await expect(dialog.getByRole('option').first()).toBeVisible()
		await page.mouse.click(5, page.viewportSize().height - 5)
		await expect(dialog).toHaveCount(0)

		await openSearch(page, isMobile)
		await expect(input).toHaveValue('')
		await expect(dialog.getByRole('option')).toHaveCount(0)
		await expect(dialog.getByText('Nothing found for')).toHaveCount(0)
	})
})

test('the mobile menu opens a page and closes', async ({ page, isMobile }) => {
	test.skip(!isMobile, 'the menu only exists on small screens')
	await page.goto('/introduction')
	await hydrated(page)
	await page.getByRole('button', { name: 'Toggle navigation' }).click()
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('link', { name: 'Pricing', exact: true }).click()
	await expect(page).toHaveURL('/pricing')
	await expect(
		page.getByRole('heading', { level: 1, name: 'Pricing' })
	).toBeVisible()
	await expect(dialog).toHaveCount(0)
})

test('a code block switches language and copies its code', async ({
	page,
	context,
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write'])
	await page.goto('/describe')
	await hydrated(page)
	const group = page
		.locator('.not-prose')
		.filter({ has: page.getByRole('tab', { name: 'Python' }) })
		.first()
	const tab = group.getByRole('tab', { name: 'Python' })
	await tab.click()
	await expect(tab).toHaveAttribute('aria-selected', 'true')

	const panel = group.getByRole('tabpanel')
	await expect(panel).toContainText('import requests')
	const code = await panel.locator('pre').textContent()
	await panel.getByRole('button', { name: 'Copy' }).click()
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()))
		.toBe(code)
})

// utm_content comes from the text of the link: it must not depend on how the
// page was reached (src/components/DocLink.jsx).
async function appLinks(page) {
	return page
		.locator('a[href^="https://forvoyez.com/"]')
		.filter({ visible: true })
		.evaluateAll(anchors =>
			anchors.map(a => ({
				zone: a.closest('[data-zone]')?.dataset.zone,
				text: a.textContent,
				content: new URL(a.href).searchParams.get('utm_content'),
			}))
		)
}

for (const { route, label } of [
	{ route: '/useful-links', label: 'Useful links' },
	{ route: '/pricing', label: 'Pricing' },
]) {
	test(`the links of ${route} to the app keep their utm_content after a client-side navigation`, async ({
		page,
		isMobile,
	}) => {
		test.skip(isMobile, 'the sidebar only exists on large screens')
		await page.goto(route)
		await hydrated(page)
		const direct = await appLinks(page)
		expect(direct.some(link => link.zone === 'main')).toBe(true)
		expect(direct.filter(link => !link.content)).toEqual([])

		await page.goto('/introduction')
		await hydrated(page)
		await page.evaluate(() => {
			window.stillTheSamePage = true
		})
		await page
			.locator('[data-zone="sidebar"]')
			.getByRole('link', { name: label, exact: true })
			.click()
		await expect(page).toHaveURL(route)
		await expect.poll(() => appLinks(page)).toEqual(direct)
		expect(await page.evaluate(() => window.stillTheSamePage)).toBe(true)
	})
}
