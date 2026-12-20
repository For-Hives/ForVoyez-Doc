// Renovate merges minor, patch and lock file updates alone, and a merge deploys.
// Both delays are needed: Renovate does not check the age of the packages its
// lock file maintenance brings in, pnpm does the resolving there. Run with
// `pnpm test`.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const root = path.join(import.meta.dirname, '..')
const renovate = JSON.parse(
	fs.readFileSync(path.join(root, 'renovate.json'), 'utf8')
)
const workspace = fs.readFileSync(
	path.join(root, 'pnpm-workspace.yaml'),
	'utf8'
)

const THREE_DAYS_IN_MINUTES = 3 * 24 * 60

test('Renovate waits three days after a release', () => {
	assert.equal(renovate.minimumReleaseAge, '3 days')
})

test('no package rule removes the Renovate delay', () => {
	for (const rule of renovate.packageRules) {
		assert.ok(!('minimumReleaseAge' in rule), JSON.stringify(rule))
	}
})

test('pnpm refuses the same releases during lock file maintenance', () => {
	assert.equal(renovate.lockFileMaintenance.automerge, true)
	const age = workspace.match(/^minimumReleaseAge: (\d+)$/m)?.[1]
	assert.equal(Number(age), THREE_DAYS_IN_MINUTES)
})

test('no package escapes the pnpm delay', () => {
	assert.doesNotMatch(workspace, /minimumReleaseAgeExclude/)
})

test('Renovate skips the releases that are still inside the delay', () => {
	assert.equal(renovate.internalChecksFilter, 'strict')
})

// The pnpm delay above still applies to them: a fix younger than three days is
// proposed at once, and its lock file resolves once the release is old enough.
test('a security fix is proposed without the Renovate delay', () => {
	assert.equal(renovate.vulnerabilityAlerts.enabled, true)
	assert.equal(renovate.vulnerabilityAlerts.minimumReleaseAge, null)
	assert.equal(renovate.osvVulnerabilityAlerts, true)
})

test('no major is merged without a human', () => {
	assert.notEqual(renovate.automerge, true)
	for (const rule of renovate.packageRules) {
		if (rule.automerge === true) {
			assert.ok(
				rule.matchUpdateTypes && !rule.matchUpdateTypes.includes('major'),
				JSON.stringify(rule)
			)
		}
	}
	// the last rule to speak about majors in general must refuse the merge
	const majors = renovate.packageRules.filter(
		rule => rule.matchUpdateTypes?.includes('major') && !rule.matchPackageNames
	)
	assert.equal(majors.at(-1)?.automerge, false)
})

test('a major pull request is opened with the "major" label', () => {
	const majors = renovate.packageRules.filter(
		rule => rule.matchUpdateTypes?.includes('major') && !rule.matchPackageNames
	)
	assert.deepEqual(majors.at(-1)?.addLabels, ['major'])
})

// The block is forced over every other rule (Renovate copies it into `force`):
// an automerge here would also merge a major security fix, and an `addLabels`
// here would replace the "major" label of a major security fix. `labels` keeps
// both: "security" from here, "major" from the major rule.
test('a security fix gets the "security" label and no merge rule of its own', () => {
	assert.deepEqual(renovate.vulnerabilityAlerts.labels, ['security'])
	assert.ok(!('addLabels' in renovate.vulnerabilityAlerts))
	assert.ok(!('automerge' in renovate.vulnerabilityAlerts))
	for (const rule of renovate.packageRules) {
		assert.ok(!('labels' in rule), JSON.stringify(rule))
	}
})

test('a 0.x package merges its patches alone, never its minors', () => {
	const merged = renovate.packageRules.filter(rule => rule.automerge === true)
	const zero = merged.filter(rule => rule.matchCurrentVersion === '/^v?0\\./')
	assert.equal(zero.length, 1)
	assert.deepEqual(zero[0].matchUpdateTypes, ['patch'])
	for (const rule of merged) {
		if (rule.matchUpdateTypes?.includes('minor')) {
			assert.equal(rule.matchCurrentVersion, '!/^v?0\\./', JSON.stringify(rule))
		}
	}
})

test('a replacement is never merged without a human', () => {
	for (const rule of renovate.packageRules) {
		if (rule.automerge === true) {
			assert.ok(
				!rule.matchUpdateTypes?.includes('replacement'),
				JSON.stringify(rule)
			)
		}
	}
	const replacements = renovate.packageRules.filter(rule =>
		rule.matchUpdateTypes?.includes('replacement')
	)
	assert.equal(replacements.at(-1)?.automerge, false)
})

test('the Dependency Dashboard stays on (config:recommended)', () => {
	assert.ok(renovate.extends.includes('config:recommended'))
	assert.notEqual(renovate.dependencyDashboard, false)
})
