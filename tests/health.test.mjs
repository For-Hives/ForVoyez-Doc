// The health route that the deployment checks. Run with `pnpm test`.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { dynamic, GET } from '../src/app/api/health/route.js'

test('/api/health answers 200, uncached, and says nothing else', async () => {
	const response = GET()
	assert.equal(response.status, 200)
	assert.equal(response.headers.get('cache-control'), 'no-store')
	assert.deepEqual(await response.json(), { status: 'ok' })
	// answered by the running server, never a file written at build time
	assert.equal(dynamic, 'force-dynamic')
})

test('no proxy or middleware stands in front of it', () => {
	const root = path.join(import.meta.dirname, '..')
	for (const file of ['proxy', 'middleware']) {
		for (const ext of ['js', 'mjs', 'jsx', 'ts']) {
			assert.ok(!fs.existsSync(path.join(root, `${file}.${ext}`)), file)
			assert.ok(!fs.existsSync(path.join(root, 'src', `${file}.${ext}`)), file)
		}
	}
})
