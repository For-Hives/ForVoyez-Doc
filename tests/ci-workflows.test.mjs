// A pull request runs these workflows with a token of the repository, and
// Renovate merges on their result. They must not be able to write to the
// repository, and must run the code that was reviewed: actions pinned to a
// commit, kept up to date by Renovate. Run with `pnpm test`.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const root = path.join(import.meta.dirname, '..')
const dir = path.join(root, '.github', 'workflows')
const workflows = fs
	.readdirSync(dir)
	.filter(file => /\.ya?ml$/.test(file))
	.map(file => ({
		file,
		source: fs.readFileSync(path.join(dir, file), 'utf8'),
	}))
const renovate = JSON.parse(
	fs.readFileSync(path.join(root, 'renovate.json'), 'utf8')
)

test('every workflow gives its jobs a read-only token', () => {
	assert.ok(workflows.length > 0)
	for (const { file, source } of workflows) {
		assert.match(source, /^permissions:\n {2}contents: read\n\n/m, file)
		// no job widens it again
		assert.equal(source.match(/^\s*permissions:/gm).length, 1, file)
	}
})

test('every action is pinned to a full commit, with its version', () => {
	for (const { file, source } of workflows) {
		const uses = source.match(/^\s*(?:- )?uses: .*$/gm) ?? []
		assert.ok(uses.length > 0, file)
		for (const line of uses) {
			assert.match(line, /@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${file}: ${line}`)
		}
	}
	assert.ok(renovate.extends.includes('helpers:pinGitHubActionDigests'))
})

test('no checkout leaves the token in the git configuration', () => {
	for (const { file, source } of workflows) {
		const checkouts = source.match(/uses: actions\/checkout@/g) ?? []
		const kept = source.match(/persist-credentials: false/g) ?? []
		assert.equal(kept.length, checkouts.length, file)
	}
})

test('every job has a time limit', () => {
	for (const { file, source } of workflows) {
		const jobs = source.match(/^ {4}runs-on:/gm) ?? []
		const limits = source.match(/^ {4}timeout-minutes: \d+$/gm) ?? []
		assert.ok(jobs.length > 0, file)
		assert.equal(limits.length, jobs.length, file)
	}
})

test('the pull request workflow reads no secret', () => {
	const build = workflows.find(({ file }) => file === 'build-test.yml')
	assert.ok(build, 'build-test.yml not found')
	assert.doesNotMatch(build.source, /secrets\./)
})

// Renovate merges on the result of lint-and-build: the built site must start
// and serve its pages there, not only compile.
test('the pull request workflow starts the built site and checks its pages', () => {
	const build = workflows.find(({ file }) => file === 'build-test.yml')
	const steps = build.source.split('\n  nixpacks-install:')[0]
	const buildAt = steps.indexOf('run: pnpm build')
	const smokeAt = steps.indexOf('run: pnpm test:smoke')
	assert.ok(buildAt > 0 && smokeAt > buildAt)
})

// Same job for the browser tests: a job of its own would not be required on
// main, and a failure there would not stop a merge.
test('the pull request workflow opens the built site in a browser', () => {
	const build = workflows.find(({ file }) => file === 'build-test.yml')
	const steps = build.source.split('\n  nixpacks-install:')[0]
	const buildAt = steps.indexOf('run: pnpm build')
	const e2eAt = steps.indexOf('run: pnpm test:e2e')
	assert.ok(buildAt > 0 && e2eAt > buildAt)
	assert.doesNotMatch(steps, /continue-on-error/)
})
