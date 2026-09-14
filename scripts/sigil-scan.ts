// Count candidate manifest-rag sigils in prose (fenced + inline code stripped)
// across the repository's Markdown and renown corpus.
import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const SKIP = new Set([".git", ".claude", ".worktrees", "_to_delete", "node_modules"])
// Pass an explicit root to scan dependencies: `sigil-scan.ts ./node_modules`.
// The two-corpus figure requires TWO runs; one invocation never produces it.
const files: string[] = []
function walk(dir: string) {
	for (const e of readdirSync(dir)) {
		if (SKIP.has(e)) continue
		const p = join(dir, e)
		let s; try { s = statSync(p) } catch { continue }
		if (s.isDirectory()) walk(p)
		else if (e.endsWith(".md") || e.endsWith(".rn")) files.push(p)
	}
}
walk(process.argv[2] ?? ".")

const stripCode = (t: string) =>
	t.replace(/^```[\s\S]*?^```/gm, "").replace(/`[^`\n]*`/g, "")

const candidates: Record<string, RegExp> = {
	"^ (bare caret, rule 9's protection)": /\^/g,
	"^^": /\^\^/g,
	"^@": /\^@/g,
	"@^": /@\^/g,
	"~^": /~\^/g,
	"^~": /\^~/g,
	"^>": /\^>/g,
	"^:": /\^:/g,
	"@@": /@@/g,
	"~~": /~~/g,
	"»": /»/g,
	"→": /→/g,
}

const counts: Record<string, { hits: number; files: Set<string> }> = {}
for (const k of Object.keys(candidates)) counts[k] = { hits: 0, files: new Set() }

let prose = 0
for (const f of files) {
	const t = stripCode(readFileSync(f, "utf8"))
	prose += t.length
	for (const [k, re] of Object.entries(candidates)) {
		const m = t.match(re)
		if (m) {
			counts[k].hits += m.length
			counts[k].files.add(f)
		}
	}
}

console.log(`files: ${files.length}   prose bytes (code stripped): ${prose.toLocaleString()}`)
console.log("")
console.log("sigil".padEnd(36) + "hits".padStart(8) + "files".padStart(8))
for (const [k, v] of Object.entries(counts))
	console.log(k.padEnd(36) + String(v.hits).padStart(8) + String(v.files.size).padStart(8))
