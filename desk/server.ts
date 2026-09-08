// The desk server -- a small local web app for one renown file.
//
// Three endpoints:
//   GET  /render   -> the current file compiled to HTML (via scripts/renown-html.ts)
//   GET  /raw      -> the current file's raw text (for a "view source" toggle)
//   POST /run      -> { prompt: string, model: string, ragFilter?: string[] }
//                     appends the prompt, dispatches to the chosen backend,
//                     appends its response, returns { ok, model, appended }
//
// Design note (context minimization): what actually gets SENT to a backend is
// never the raw growing file. It is: the desk protocol header (fixed, small)
// plus a PROJECTION of the file selected by rag -- reusing
// scripts/renown-project.ts, the same tool built earlier tonight for exactly
// this purpose, rather than inventing a second selector. Default projection is
// `--rags claim,because,unresolved,prompt,run,model` (the desk's own
// vocabulary plus the headline layer), which is far smaller than the full
// file once it grows past a handful of entries.
import { spawnSync } from "node:child_process"
import { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

const ROOT = dirname(dirname(new URL(import.meta.url).pathname))
const DESK_FILE = join(ROOT, "desk", "session.rn")
const PORT = 8787

// ---- backend dispatch --------------------------------------------------

type Backend = { label: string; kind: "claude" | "agy" | "lmstudio"; model: string }

const BACKENDS: Record<string, Backend> = {
	"sonnet-5": { label: "Claude Sonnet 5", kind: "claude", model: "claude-sonnet-5" },
	"opus-5": { label: "Claude Opus 5", kind: "claude", model: "claude-opus-5" },
	"fable-5.1": { label: "Claude Fable 5.1", kind: "claude", model: "claude-fable-5-1" },
	"fable-5": { label: "Claude Fable (latest alias)", kind: "claude", model: "fable" },
	"gemini-3.8-flash": {
		label: "Gemini 3.8 Flash (high reasoning)",
		kind: "agy",
		model: "gemini-3.8-flash-high",
	},
	"local-writer": { label: "LM Studio: local-writer", kind: "lmstudio", model: "local-writer" },
	"local-math": { label: "LM Studio: local-math", kind: "lmstudio", model: "local-math" },
}

function escapeRenown(text: string): string {
	// Escape renown's three active tokens so a model's raw reply can never be
	// misread as this file's own syntax -- the exact corruption class found
	// and fixed repeatedly earlier tonight, applied here at the one point
	// where untrusted text enters a .rn file.
	return text.replace(/\\/g, "\\\\").replace(/\{</g, "\\{<").replace(/>\}/g, "\\>}").replace(/\^/g, "\\^")
}

async function callClaude(model: string, packagedPrompt: string): Promise<string> {
	const proc = spawnSync(
		"claude",
		// NOT --bare: it forces raw-API-key auth (CLAUDE_CODE_SIMPLE=1) and
		// fails "Not logged in" under the desktop app's own OAuth session --
		// confirmed live. --safe-mode gets the same "no customization" effect
		// (CLAUDE.md, hooks, plugins, MCP, output styles all off) without
		// touching auth -- also confirmed live. It does NOT restrict tool
		// access, which is deliberate: his own instruction allows a capable
		// agent to explore further (follow a linked rag, read the spec) --
		// only the LM-Studio/no-tool backends are held to "the packaged text
		// is truly all you get."
		["--print", "--safe-mode", "--model", model, "--output-format", "text"],
		{ input: packagedPrompt, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 240_000 },
	)
	if (proc.status !== 0) {
		throw new Error(`claude CLI exited ${proc.status}: ${proc.stderr || proc.stdout}`)
	}
	return proc.stdout.trim()
}

async function callAgy(model: string, packagedPrompt: string): Promise<string> {
	const proc = spawnSync(
		"agy",
		["--model", model, "--sandbox", `--print=${packagedPrompt}`],
		{ encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 240_000 },
	)
	if (proc.status !== 0) {
		throw new Error(`agy CLI exited ${proc.status}: ${proc.stderr || proc.stdout}`)
	}
	return proc.stdout.trim()
}

async function callLmStudio(model: string, packagedPrompt: string): Promise<string> {
	// LM Studio's local server can require a bearer token even on localhost
	// (a per-install GUI setting, not something `lms` exposes as a CLI flag --
	// checked: `lms server start --help` has --port/--bind/--cors only). If
	// LMSTUDIO_API_KEY is set, send it; if the "require API key" toggle is
	// off, no header is needed at all and this is simply unused.
	const key = process.env.LMSTUDIO_API_KEY
	const res = await fetch("http://localhost:1234/v1/chat/completions", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			...(key ? { authorization: `Bearer ${key}` } : {}),
		},
		body: JSON.stringify({
			model,
			messages: [{ role: "user", content: packagedPrompt }],
			temperature: 0.4,
		}),
	})
	if (!res.ok) throw new Error(`LM Studio ${res.status}: ${await res.text()}`)
	const json = (await res.json()) as { choices: { message: { content: string } }[] }
	return json.choices?.[0]?.message?.content?.trim() ?? "(empty response)"
}

async function dispatch(backendKey: string, packagedPrompt: string): Promise<string> {
	const b = BACKENDS[backendKey]
	if (!b) throw new Error(`unknown backend: ${backendKey}`)
	if (b.kind === "claude") return callClaude(b.model, packagedPrompt)
	if (b.kind === "agy") return callAgy(b.model, packagedPrompt)
	return callLmStudio(b.model, packagedPrompt)
}

// ---- the packaged prompt: what actually goes to the model --------------

const PROTOCOL_HEADER_MARK = "## Tonight, so far"

function protocolHeader(fileText: string): string {
	// Everything before the digest heading is the fixed, small "how to read
	// this" section -- see desk/session.rn's own `soverain/desk-protocol@1`
	// record for what it says and why it is written the way it is.
	const idx = fileText.indexOf(PROTOCOL_HEADER_MARK)
	return idx === -1 ? fileText : fileText.slice(0, idx)
}

function project(ragCsv: string): string {
	const cliPath = join(ROOT, "scripts", "renown-project.ts")
	const proc = spawnSync("bun", ["run", cliPath, DESK_FILE, "--rags", ragCsv], {
		encoding: "utf8",
		maxBuffer: 32 * 1024 * 1024,
	})
	if (proc.status !== 0) return "" // projector found nothing at this rag set; not fatal
	return proc.stdout
}

function buildPackagedPrompt(fileText: string, newPromptText: string, ragFilter: string[]): string {
	const header = protocolHeader(fileText)
	const projection = project(ragFilter.join(","))
	return [
		header.trim(),
		"",
		"---",
		"",
		"## The rest of the desk, filtered to the sections most likely to matter",
		"(context-minimized; ask for the full file if this is not enough)",
		"",
		projection.trim(),
		"",
		"---",
		"",
		"## The new prompt to answer",
		"",
		newPromptText.trim(),
	].join("\n")
}

// ---- appending to the desk file ----------------------------------------
//
// Atomic by construction: nothing is written to the file until BOTH the
// prompt and a successful reply exist, so a failed dispatch (a bad flag, an
// unreachable backend, a missing auth token) never leaves an orphan ^prompt
// behind for the next run to trip over. This was found the hard way, live,
// testing the agy and LM Studio backends -- see renown-agent-logs for the run.

function promptBlock(text: string, at: number): string {
	return `\n{<^prompt\n${escapeRenown(text.trim())}\n^at[${at}]>}\n`
}

function runBlock(modelKey: string, reply: string, at: number): string {
	const modelAtom = modelKey.replace(/[^a-z0-9-]/gi, "-")
	return `\n{<^run ^model(${modelAtom})\n${escapeRenown(reply.trim())}\n^at[${at}]>}\n`
}

function appendPromptAndRun(promptText: string, modelKey: string, reply: string): void {
	const cur = readFileSync(DESK_FILE, "utf8")
	const now = Math.floor(Date.now() / 1000)
	const block = promptBlock(promptText, now) + runBlock(modelKey, reply, now + 1)
	writeFileSync(DESK_FILE, cur.trimEnd() + "\n" + block)
}

// ---- marking a span: the reader writes a rag into his own document -------
//
// desk/render-contract.rn section 4. Two cases, and the second is the one
// that needs care:
//
//   (a) The selection lands inside ONE sequence -> append the rag to that
//       sequence's own rag list, just before its closing delimiter.
//   (b) The selection crosses sequences with no common parent -> wrap exactly
//       those siblings in a NEW containing sequence carrying the rag. The
//       containment forest gains a node; nothing is split and nothing is
//       silently dropped. This is the ONLY structural edit the desk performs
//       on its own.

interface SeqSpan {
	id: string
	parentId: string | null
	startByte: number
	endByte: number
}

function readSpans(): SeqSpan[] {
	const cliPath = join(ROOT, "packages", "renown-index", "src", "cli.ts")
	const proc = spawnSync("bun", ["run", cliPath, "ast", DESK_FILE, "--json"], {
		encoding: "utf8",
		maxBuffer: 128 * 1024 * 1024,
	})
	if (proc.status !== 0) throw new Error(`ast failed: ${proc.stderr || proc.stdout}`)
	const ast = JSON.parse(proc.stdout) as {
		sequences: { id: string; parentId: string | null; span: { startByte: number; endByte: number } | null }[]
	}
	return ast.sequences
		.filter((s) => s.span)
		.map((s) => ({ id: s.id, parentId: s.parentId, startByte: s.span!.startByte, endByte: s.span!.endByte }))
}

// The AST reports UTF-8 BYTE offsets; a JS string is UTF-16. This document is
// full of em-dashes, so slicing the string by byte offset silently corrupts it.
// Every edit below therefore happens in Buffer space and converts once, at the
// end. `startByte` points at the `{<`; `endByte` is exclusive, just past `>}`.

/** Insert ` ^name` immediately before a sequence's closing `>}`. */
function addRagToSequence(buf: Buffer, span: SeqSpan, rag: string): Buffer {
	const close = span.endByte - 2 // the `>` of the closing `>}`
	if (buf.slice(close, span.endByte).toString("utf8") !== ">}") {
		throw new Error("sequence does not end where the parser said it does")
	}
	return Buffer.concat([buf.slice(0, close), Buffer.from(` ^${rag}`, "utf8"), buf.slice(close)])
}

function markSpans(ids: string[], rag: string, note: string): { wrapped: boolean } {
	const safeRag = rag.replace(/[^a-zA-Z][^a-zA-Z0-9_-]*$/g, "").replace(/[^a-zA-Z0-9_-]/g, "-")
	if (!/^[a-zA-Z]/.test(safeRag)) throw new Error(`"${rag}" is not a legal rag name (must start with a letter)`)

	const spans = readSpans()
	const chosen = spans.filter((s) => ids.includes(s.id))
	if (!chosen.length) throw new Error("no matching sequence found")

	let buf = readFileSync(DESK_FILE)
	let wrapped = false

	if (chosen.length === 1) {
		buf = addRagToSequence(buf, chosen[0], safeRag)
	} else {
		// Case (b): wrap exactly the byte range covering every chosen sibling
		// in one new sequence, which becomes their parent in the forest.
		const lo = Math.min(...chosen.map((s) => s.startByte))
		const hi = Math.max(...chosen.map((s) => s.endByte))
		buf = Buffer.concat([
			buf.slice(0, lo),
			Buffer.from("{<", "utf8"),
			buf.slice(lo, hi),
			Buffer.from(` ^${safeRag}>}`, "utf8"),
			buf.slice(hi),
		])
		wrapped = true
	}

	// A note is its own sequence, never filtered out by saturation, appended
	// after the marked material so it reads where he wrote it.
	if (note.trim()) {
		const comment = `\n\n{<^comment ^at[${Math.floor(Date.now() / 1000)}]\n${escapeRenown(note.trim())}\n>}\n`
		buf = Buffer.concat([
			Buffer.from(buf.toString("utf8").trimEnd(), "utf8"),
			Buffer.from(comment, "utf8"),
		])
	}

	writeFileSync(DESK_FILE, buf)

	// Fail loudly rather than leave a corrupt document: if the edit broke the
	// file, put it back exactly as it was and say so.
	const check = spawnSync("bun", [join(ROOT, "packages", "renown-index", "src", "cli.ts"), "check", DESK_FILE], {
		encoding: "utf8",
	})
	if (check.status !== 0) {
		writeFileSync(DESK_FILE, readFileSync(DESK_FILE + ".bak", "utf8"))
		throw new Error(`edit rejected, document restored: ${check.stdout || check.stderr}`)
	}
	return { wrapped }
}

// ---- revealed preference: every interaction is an observation ------------

const SIGNAL_LOG = join(ROOT, "desk", "signals.jsonl")

function logSignal(kind: string, payload: unknown): void {
	const line = JSON.stringify({ at: new Date().toISOString(), kind, payload, variant: currentVariant() })
	appendFileSync(SIGNAL_LOG, line + "\n")
}

/** The renderer variant currently on trial. See desk/experiment.rn. */
function currentVariant(): string {
	try {
		return readFileSync(join(ROOT, "desk", "champion.txt"), "utf8").trim() || "base"
	} catch {
		return "base"
	}
}

// ---- HTTP server ---------------------------------------------------------

const server = Bun.serve({
	port: PORT,
	async fetch(req) {
		const url = new URL(req.url)

		if (url.pathname === "/" || url.pathname === "/index.html") {
			return new Response(readFileSync(join(ROOT, "desk", "index.html")), {
				headers: { "content-type": "text/html" },
			})
		}

		if (url.pathname === "/render" && req.method === "GET") {
			const cliPath = join(ROOT, "scripts", "renown-html.ts")
			const proc = spawnSync("bun", ["run", cliPath, DESK_FILE], {
				encoding: "utf8",
				maxBuffer: 32 * 1024 * 1024,
			})
			return new Response(proc.stdout || proc.stderr, {
				headers: { "content-type": "text/html" },
			})
		}

		if (url.pathname === "/raw" && req.method === "GET") {
			return new Response(readFileSync(DESK_FILE, "utf8"), {
				headers: { "content-type": "text/plain" },
			})
		}

		if (url.pathname === "/mark" && req.method === "POST") {
			try {
				const b = (await req.json()) as { ids: string[]; rag: string; note?: string; text?: string }
				copyFileSync(DESK_FILE, DESK_FILE + ".bak") // the rollback the check depends on
				const { wrapped } = markSpans(b.ids ?? [], b.rag ?? "valued", b.note ?? "")
				logSignal("mark", { rag: b.rag, ids: b.ids, wrapped, hasNote: Boolean(b.note?.trim()), text: b.text })
				return Response.json({ ok: true, wrapped })
			} catch (err) {
				return Response.json({ ok: false, error: String((err as Error).message ?? err) }, { status: 500 })
			}
		}

		if (url.pathname === "/signal" && req.method === "POST") {
			try {
				const b = (await req.json()) as { kind: string; payload: unknown }
				logSignal(b.kind, b.payload)
				return Response.json({ ok: true })
			} catch {
				return Response.json({ ok: false }, { status: 400 })
			}
		}

		if (url.pathname === "/ragdefs" && req.method === "GET") {
			// Definitions come from the render contract and the eight-rag
			// vocabulary, so the explorer explains a rag rather than only
			// counting it.
			return Response.json({
				claim: "One assertion the document makes. Carries a hairline rule.",
				because: "A reason supporting the claim it sits inside. Indented, quieter.",
				evidence: "Something a stranger could re-run or go look at. Shows its command or path.",
				fact: "His words or an observed fact, not a judgment. Always visible at every depth.",
				quote: "Verbatim words, attributed. Rendered as an attributed block.",
				confidence: "How strongly the author holds it, 0 to 1. Drawn as a bar, never a printed number.",
				unresolved: "An open question, still his to settle. Marked with an open circle.",
				instead: "The alternative that was considered and not taken. Hidden until full depth.",
				cost: "Rough size: one dot small, two medium, three large.",
				valued: "Your own mark. You highlighted this and said it mattered.",
				comment: "Your own note. Never hidden by depth, because a note you wrote is not detail.",
				prompt: "Something you asked for, saved exactly as you typed it.",
				run: "One model's complete answer to the prompt above it.",
				model: "Which model produced the run. Shown as its byline.",
			})
		}

		if (url.pathname === "/backends" && req.method === "GET") {
			return Response.json(
				Object.fromEntries(Object.entries(BACKENDS).map(([k, v]) => [k, v.label])),
			)
		}

		if (url.pathname === "/run" && req.method === "POST") {
			try {
				const body = (await req.json()) as {
					prompt: string
					model: string
					ragFilter?: string[]
				}
				if (!body.prompt?.trim()) return Response.json({ ok: false, error: "empty prompt" }, { status: 400 })
				if (!BACKENDS[body.model]) return Response.json({ ok: false, error: `unknown model ${body.model}` }, { status: 400 })

				const fileText = readFileSync(DESK_FILE, "utf8")
				const ragFilter = body.ragFilter?.length
					? body.ragFilter
					: ["claim", "because", "unresolved", "prompt", "run"]
				const packaged = buildPackagedPrompt(fileText, body.prompt, ragFilter)
				const reply = await dispatch(body.model, packaged) // throws on failure; nothing written yet
				appendPromptAndRun(body.prompt, body.model, reply) // only reached on success
				return Response.json({ ok: true, model: body.model, packagedLength: packaged.length })
			} catch (err) {
				return Response.json({ ok: false, error: String((err as Error).message ?? err) }, { status: 500 })
			}
		}

		return new Response("not found", { status: 404 })
	},
})

console.log(`desk server on http://localhost:${server.port}`)
console.log(`watching ${DESK_FILE}`)
