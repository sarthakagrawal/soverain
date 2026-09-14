// How many carets in .rn files are OUTSIDE any sequence today?
// Those are literal prose under rule 9; under "the whole file is one sequence"
// they become active tag tokens and must parse or fail.
import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
const SKIP = new Set([".git", ".claude", ".worktrees", "node_modules", "_to_delete"])
const files: string[] = []
function walk(d: string) {
	for (const e of readdirSync(d)) {
		if (SKIP.has(e)) continue
		const p = join(d, e)
		let s; try { s = statSync(p) } catch { continue }
		if (s.isDirectory()) walk(p); else if (e.endsWith(".rn")) files.push(p)
	}
}
walk(process.argv[2] ?? ".")

const strip = (t: string) => t.replace(/^```[\s\S]*?^```/gm, (m) => m.replace(/[^\n]/g, " "))
	.replace(/`[^`\n]*`/g, (m) => " ".repeat(m.length))

let outside = 0, inside = 0, badName = 0
const offenders = new Map<string, string[]>()
for (const f of files) {
	const t = strip(readFileSync(f, "utf8"))
	let depth = 0
	for (let i = 0; i < t.length; i++) {
		if (t[i] === "\\") { i++; continue }
		if (t.startsWith("{<", i)) { depth++; i++; continue }
		if (t.startsWith(">}", i)) { depth = Math.max(0, depth - 1); i++; continue }
		if (t[i] === "^") {
			// word-initial only: preceded by start, whitespace, or an opening bracket
			const prev = i === 0 ? " " : t[i - 1]
			if (!/[\s([{]/.test(prev)) continue
			if (depth > 0) { inside++; continue }
			outside++
			const rest = t.slice(i + 1, i + 40)
			if (!/^[A-Za-z]/.test(rest)) badName++   // cannot be a legal rag name
			const line = t.slice(Math.max(0, i - 40), i + 40).replace(/\n/g, " ")
			if (!offenders.has(f)) offenders.set(f, [])
			offenders.get(f)!.push(line)
		}
	}
}
console.log(`.rn files scanned: ${files.length}`)
console.log(`word-initial carets INSIDE a sequence: ${inside}`)
console.log(`word-initial carets OUTSIDE any sequence: ${outside}   (in ${offenders.size} files)`)
console.log(`  ...of those, NOT a legal rag name start (would be a hard error): ${badName}`)
console.log("")
let n = 0
for (const [f, ls] of offenders) {
	for (const l of ls) { console.log(`  ${f}\n     ${l}`); if (++n >= 12) break }
	if (n >= 12) break
}
