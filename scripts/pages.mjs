// The pages of the site and the title each one must show (the first `# ` line
// of its page.mdx), read from the sources. Shared by scripts/smoke.mjs and the
// browser tests of e2e/, so a new page is checked without being listed.
import fs from 'node:fs'
import path from 'node:path'

const appDir = path.join(import.meta.dirname, '..', 'src', 'app')

export const pages = fs
	.readdirSync(appDir, { recursive: true })
	.filter(file => path.basename(file) === 'page.mdx')
	.sort()
	.map(file => {
		const dir = path.dirname(file)
		const source = fs.readFileSync(path.join(appDir, file), 'utf8')
		return {
			route: dir === '.' ? '/' : `/${dir.split(path.sep).join('/')}`,
			title: source.match(/^# (.+)$/m)?.[1].trim(),
		}
	})
