// Smoke test of the built site: starts `pnpm start` (`next start`, what
// production runs) on a free port and checks that every page answers like it
// should. Run after `pnpm build` with `pnpm test:smoke`.
//
// Each page of src/app must answer 200 with its own title (the first `# ` line
// of its page.mdx) in an <h1>, with its own <title> and a description, the
// scripts and styles it loads must answer 200, its internal links must lead to
// a page and an anchor that exist, /api/health must answer, an unknown path
// must give a 404, and the server must log no error. What needs a browser
// (console errors, images, search, menu) is checked in e2e/.
import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'

import { pages } from './pages.mjs'

const root = path.join(import.meta.dirname, '..')

const failures = []
function check(ok, label, detail = '') {
	process.stdout.write(
		`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}\n`
	)
	if (!ok) {
		failures.push(label)
	}
}

function freePort() {
	return new Promise((resolve, reject) => {
		const server = net.createServer()
		server.on('error', reject)
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address()
			server.close(() => resolve(port))
		})
	})
}

const port = Number(process.env.SMOKE_PORT) || (await freePort())
const base = `http://127.0.0.1:${port}`

let serverLog = ''
const server = spawn('pnpm', ['start', '-p', String(port), '-H', '127.0.0.1'], {
	cwd: root,
	detached: true,
	env: { ...process.env, NODE_ENV: 'production' },
	stdio: ['ignore', 'pipe', 'pipe'],
})
server.stdout.on('data', chunk => (serverLog += chunk))
server.stderr.on('data', chunk => (serverLog += chunk))

function stopServer() {
	try {
		// the whole group: pnpm, then next
		process.kill(-server.pid, 'SIGTERM')
	} catch {
		// already gone
	}
}
process.on('exit', stopServer)

async function get(route, init) {
	return fetch(base + route, { redirect: 'manual', ...init })
}

async function waitForServer() {
	const deadline = Date.now() + 60_000
	while (Date.now() < deadline) {
		if (server.exitCode !== null) {
			return false
		}
		try {
			const response = await get('/api/health')
			if (response.status === 200) {
				return true
			}
		} catch {
			// not listening yet
		}
		await new Promise(resolve => setTimeout(resolve, 500))
	}
	return false
}

function decode(text) {
	return text
		.replace(/&amp;/g, '&')
		.replace(/&#x27;|&#39;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
}

function textOf(html) {
	return decode(html.replace(/<[^>]+>/g, ''))
		.replace(/\s+/g, ' ')
		.trim()
}

// title of a page without its own metadata (src/app/layout.jsx)
const DEFAULT_TITLE = 'ForVoyez API Reference'

// what Next.js shows when a page throws (the docs themselves mention
// "Internal Server Error", so that text alone proves nothing)
const SERVER_ERROR = /Application error: a (?:server|client)-side exception/

try {
	const started = await waitForServer()
	check(started, `the server starts on ${base}`)
	if (!started) {
		throw new Error('server not started')
	}

	// health route
	const health = await get('/api/health')
	const healthBody = await health.text()
	check(
		health.status === 200 && JSON.parse(healthBody).status === 'ok',
		'GET /api/health',
		`${health.status} ${healthBody}`
	)
	check(
		health.headers.get('cache-control') === 'no-store',
		'/api/health is not cached',
		String(health.headers.get('cache-control'))
	)

	// every page
	const assets = new Set()
	const titles = new Map()
	const idsOf = new Map()
	const links = []
	for (const { route, title } of pages) {
		const response = await get(route)
		const html = await response.text()
		const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]
		const ok =
			response.status === 200 &&
			Boolean(title) &&
			h1 !== undefined &&
			textOf(h1) === title &&
			/<title>[^<]*ForVoyez[^<]*<\/title>/.test(html) &&
			html.includes('</html>') &&
			!SERVER_ERROR.test(html)
		check(
			ok,
			`GET ${route}`,
			`${response.status}, h1 ${JSON.stringify(h1 === undefined ? null : textOf(h1))}`
		)
		for (const [, asset] of html.matchAll(
			/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css))"/g
		)) {
			assets.add(asset)
		}

		const head = html.split('</head>')[0]
		const pageTitle = textOf(head.match(/<title>([^<]*)<\/title>/)?.[1] ?? '')
		const description = head.match(
			/<meta name="description" content="([^"]*)"/
		)?.[1]
		check(
			pageTitle !== '' &&
				pageTitle !== DEFAULT_TITLE &&
				!titles.has(pageTitle) &&
				Boolean(description?.trim()),
			`${route} has its own title and a description`,
			titles.has(pageTitle)
				? `${pageTitle}, already used by ${titles.get(pageTitle)}`
				: pageTitle
		)
		titles.set(pageTitle, route)

		// the scripts carry the page a second time, as data
		const body = html.replace(/<script\b[\s\S]*?<\/script>/g, '')
		idsOf.set(
			route,
			new Set([...body.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => decode(id)))
		)
		for (const [, href] of body.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
			links.push({ route, url: new URL(decode(href), base + route) })
		}
	}

	// the internal links and their anchors
	const internal = links.filter(({ url }) => url.origin === base)
	const anchors = internal.filter(({ url }) => url.hash)
	const broken = internal.filter(({ url }) => {
		const ids = idsOf.get(url.pathname)
		return !ids || (url.hash && !ids.has(decodeURIComponent(url.hash.slice(1))))
	})
	for (const { route, url } of broken) {
		check(false, `link of ${route} to ${url.pathname}${url.hash}`, 'no target')
	}
	check(
		anchors.length > 0 && broken.length === 0,
		'the internal links and anchors have a target',
		`${internal.length} links, ${anchors.length} with an anchor`
	)

	// the scripts and styles the pages load
	check(assets.size > 0, 'the pages load scripts and styles', `${assets.size}`)
	for (const asset of assets) {
		const response = await get(asset)
		await response.arrayBuffer()
		if (response.status !== 200) {
			check(false, `GET ${asset}`, String(response.status))
		}
	}
	check(
		!failures.some(label => label.startsWith('GET /_next/')),
		`the ${assets.size} scripts and styles answer 200`
	)

	// security headers (next.config.mjs)
	const home = await get('/')
	await home.arrayBuffer()
	check(
		home.headers.get('x-content-type-options') === 'nosniff' &&
			home.headers.has('strict-transport-security'),
		'the security headers are sent'
	)

	// sitemap and robots
	const sitemap = await get('/sitemap.xml')
	const sitemapBody = await sitemap.text()
	const locs = sitemapBody.match(/<loc>/g)?.length ?? 0
	check(
		sitemap.status === 200 && locs === pages.length,
		'GET /sitemap.xml',
		`${sitemap.status}, ${locs} pages`
	)
	const robots = await get('/robots.txt')
	await robots.arrayBuffer()
	check(robots.status === 200, 'GET /robots.txt', String(robots.status))

	// an unknown path is a 404, not an error
	const missing = await get('/this-page-does-not-exist')
	const missingHtml = await missing.text()
	check(
		missing.status === 404 && !SERVER_ERROR.test(missingHtml),
		'an unknown path gives a 404',
		String(missing.status)
	)
} catch (error) {
	check(false, 'the smoke test ran to the end', error.message)
} finally {
	// give the server a moment to write what it logs after the last response
	await new Promise(resolve => setTimeout(resolve, 500))
	const errors = serverLog.split('\n').filter(line => /⨯|\bError\b/.test(line))
	check(errors.length === 0, 'the server logs no error', errors[0] ?? '')
	stopServer()
}

if (failures.length > 0) {
	process.stdout.write(
		`\n${failures.length} check(s) failed. Server output:\n${serverLog}\n`
	)
	process.exit(1)
}
process.stdout.write(`\nall checks passed (${pages.length} pages)\n`)
