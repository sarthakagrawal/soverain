// Deterministic renown -> HTML compiler for the desk app.
//
// Design (per prompts/2026-09-08-0011-...): the same .rn file must (a) render
// well as HTML for a human reading in a browser, and (b) be readable raw, as
// plain text, by any agent -- so this compiler is purely ADDITIVE. It never
// changes what a plain-text reader sees; it wraps each sequence in a <section>
// carrying its rag names as data attributes and CSS classes, so the browser
// can style, collapse, and filter by rag without a second copy of the content
// existing anywhere. Rags stay visible in the rendered text (not stripped,
// unlike `renown compile`) because a human working the desk needs to see what
// an agent tagged, not just prose with the annotation removed.
//
// No parsing logic lives here: this shells out to the shipped `renown ast
// --json` verb and walks its tree, so it can never disagree with the real
// compiler about what a document means.
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"

interface Occurrence {
	id: string
	name: string
	modifier: unknown
	metaRags: string[]
}
interface Seq {
	id: string
	parentId: string | null
	virtualKind: string | null
	value: string
	rags: string[]
}
interface Ast {
	ok: boolean
	sequences: Seq[]
	occurrences: Occurrence[]
	lints?: unknown[]
}

function esc(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
}

export function compileToHtml(file: string): string {
	const cliPath = new URL(
		"../packages/renown-index/src/cli.ts",
		import.meta.url,
	).pathname
	const proc = spawnSync("bun", ["run", cliPath, "ast", file, "--json"], {
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	})
	if (proc.status !== 0) {
		return `<pre class="desk-error">renown ast failed on ${esc(file)}:\n${esc(
			proc.stderr || proc.stdout || "unknown error",
		)}</pre>`
	}
	const ast: Ast = JSON.parse(proc.stdout)
	const byId = new Map(ast.sequences.map((s) => [s.id, s]))
	const ragName = new Map(ast.occurrences.map((o) => [o.id, o.name]))
	const children = new Map<string, Seq[]>()
	for (const s of ast.sequences) {
		if (!s.parentId) continue
		const arr = children.get(s.parentId) ?? []
		arr.push(s)
		children.set(s.parentId, arr)
	}
	const root = ast.sequences.find((s) => s.virtualKind === "document")

	function renderSeq(s: Seq, depth: number): string {
		const names = s.rags.map((r) => ragName.get(r) ?? r)
		const cls = ["rn-seq", ...names.map((n) => `rag-${n}`)].join(" ")
		const badges = names
			.map((n) => `<span class="rn-badge" data-rag="${esc(n)}">^${esc(n)}</span>`)
			.join("")
		const kids = (children.get(s.id) ?? [])
			.map((c) => renderSeq(c, depth + 1))
			.join("\n")
		const text = s.value.trim()
			? `<span class="rn-text">${esc(s.value.trim())}</span>`
			: ""
		return `<section class="${cls}" data-depth="${depth}" data-rags="${esc(
			names.join(","),
		)}">${badges}${text}${kids ? `\n${kids}` : ""}</section>`
	}

	const body = root
		? (children.get(root.id) ?? []).map((c) => renderSeq(c, 0)).join("\n")
		: "<p><em>empty document</em></p>"

	return `<article class="rn-doc" data-source="${esc(file)}">\n${body}\n</article>`
}

if (import.meta.main) {
	const file = process.argv[2]
	if (!file) {
		console.error("usage: bun run scripts/renown-html.ts <file.rn>")
		process.exit(2)
	}
	readFileSync(file, "utf8") // fail loudly if the file doesn't exist
	console.log(compileToHtml(file))
}
