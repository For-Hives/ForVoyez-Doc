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

const { dependencies, devDependencies } = JSON.parse(
	fs.readFileSync(path.join(root, 'package.json'), 'utf8')
)

const ONE_DAY_IN_MINUTES = 24 * 60

// Released together with the same version: excluding next alone would block its fix.
const NEXT_FAMILY = ['next', '@next/*']

// What Renovate writes for a security fix: package@1.2.3, or package@1.2.3 || 1.2.4.
const SECURITY_FIX =
	/^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+[\w.+-]*( \|\| \d+\.\d+\.\d+[\w.+-]*)*$/

// A line this function cannot read is returned as is, so the test refuses it.
function excludedFromPnpmDelay() {
	const lines =
		workspace.split(/^minimumReleaseAgeExclude:\n/m)[1]?.split('\n') ?? []
	const end = lines.findIndex(line => /^[^\s#-]/.test(line))
	return lines
		.slice(0, end === -1 ? undefined : end)
		.filter(line => line.trim() && !line.trim().startsWith('#'))
		.map(line => line.match(/^\s*- (["']?)(.*?)\1\s*$/)?.[2] ?? line)
}

test('Renovate waits one day after a release', () => {
	assert.equal(renovate.minimumReleaseAge, '1 day')
})

test('no package rule removes the Renovate delay', () => {
	for (const rule of renovate.packageRules) {
		assert.ok(!('minimumReleaseAge' in rule), JSON.stringify(rule))
	}
})

test('pnpm refuses the same releases during lock file maintenance', () => {
	assert.equal(renovate.lockFileMaintenance.automerge, true)
	const age = workspace.match(/^minimumReleaseAge: (\d+)$/m)?.[1]
	assert.equal(Number(age), ONE_DAY_IN_MINUTES)
})

test('only Next and exact security fixes escape the pnpm delay', () => {
	// a single line, in the form read above: nothing can be excluded out of sight
	assert.equal(workspace.match(/minimumReleaseAgeExclude\b/g)?.length, 1)
	const excluded = excludedFromPnpmDelay()
	for (const name of NEXT_FAMILY) assert.ok(excluded.includes(name), name)
	for (const entry of excluded) {
		if (!NEXT_FAMILY.includes(entry)) assert.match(entry, SECURITY_FIX)
	}
})

test('Next stays at an exact version, as nothing delays its releases in pnpm', () => {
	const next = Object.entries({ ...dependencies, ...devDependencies }).filter(
		([name]) => /^(next$|@next\/)/.test(name)
	)
	assert.ok(next.some(([name]) => name === 'next'))
	for (const [name, version] of next) {
		assert.match(version, /^\d+\.\d+\.\d+(-[\w.]+)?$/, name)
	}
})

test('Renovate skips the releases that are still inside the delay', () => {
	assert.equal(renovate.internalChecksFilter, 'strict')
})

// toolSettings lets Renovate add the fix to minimumReleaseAgeExclude, as
// package@version: without it, pnpm would refuse a fix younger than one day.
test('a security fix waits neither for Renovate nor for pnpm', () => {
	assert.equal(renovate.vulnerabilityAlerts.enabled, true)
	assert.equal(renovate.vulnerabilityAlerts.minimumReleaseAge, null)
	assert.equal(renovate.osvVulnerabilityAlerts, true)
	assert.equal(
		renovate.toolSettings.minimumReleaseAgeExcludeSecurityUpdates,
		true
	)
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
