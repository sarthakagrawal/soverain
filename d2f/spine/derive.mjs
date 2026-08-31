#!/usr/bin/env node
// d2f/spine/derive.mjs
//
// ^why Pure Node, zero dependencies. Parses launches.rn + config.rn, derives
// `day` and `ordinal` for every launch record under the Twelve-Days rule,
// resolves calendar dates from launch_start when it is set, and writes a
// deterministic launches.json. Refuses to run — throws before writing
// anything — if the triangular invariant fails.
//
// ^invariant The Twelve-Days rule: on day n (n = 1..days), every category
// k <= n contributes exactly k works, consumed in day order. For a
// category-k record at 1-indexed `index` i, this gives, in closed form:
//
//     day(k, i) = k + floor((i - 1) / k)
//
// Proof sketch: category k is inactive before day k (no category-k record
// exists with day < k), then becomes active on day k and stays active
// through day `days` (the last day), contributing exactly k works on each
// active day (that is the rule's own statement, not a derived fact). So the
// k works land in day-sized buckets of k: works 1..k -> day k (bucket 0),
// works k+1..2k -> day k+1 (bucket 1), and so on. The 1-indexed work i falls
// in bucket floor((i-1)/k), so its day is k + floor((i-1)/k). This predicts,
// and this module checks:
//   - day totals (n(n+1)/2 works launch on day n): 1, 3, 6, 10, 15 for
//     days 1..5 (days=5), summing to 35.
//   - category totals (k contributes on every day from k to `days`, i.e.
//     (days - k + 1) days, k works each): k * (days - k + 2), i.e. with
//     capstone_day = days + 1, k * (capstone_day - k): 5, 8, 9, 8, 5 for
//     k = 1..5, also summing to 35.
// The capstone is not subject to this formula: it is fixed at
// `capstone_day` (day 6) by fiat, as record 36.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const D2F_DIR = join(__dirname, '..');

// ---------------------------------------------------------------------------
// Renown record parsing
// ---------------------------------------------------------------------------

/**
 * Parse every `{<record: TYPE ... ^rag ...>}` sequence out of a renown (.rn)
 * source string. Returns an array of { type, fields, rags, raw }.
 *
 * Format (see progress/FORMAT.rn + progress/records.rn):
 *   {<record: TYPE
 *   schema: ns/type@N
 *   key: value
 *   key: value
 *   ^rag ^rag>}
 *
 * A line that does not match `key: value` is treated as a continuation of
 * the previous field's value (appended with a single space), so long prose
 * in `notes` may be hand-wrapped for readability without breaking parsing.
 * The final line of a record — the one carrying only `^rag` tokens — ends
 * the field list.
 */
function parseRecords(source) {
	const records = [];
	const blockRe = /\{<([\s\S]*?)>\}/g;
	let m;
	while ((m = blockRe.exec(source)) !== null) {
		const body = m[1];
		const lines = body
			.split('\n')
			.map((l) => l.trim())
			.filter((l) => l.length > 0);
		if (lines.length === 0) continue;
		if (!/^record:\s*/.test(lines[0])) continue; // not a data record (e.g. plain prose sequence)

		const type = lines[0].replace(/^record:\s*/, '').trim();

		// The last line is the rag line: only ^word tokens, nothing else.
		const lastLine = lines[lines.length - 1];
		const isRagLine = /^(\^[\w-]+\s*)+$/.test(lastLine);
		if (!isRagLine) {
			throw new Error(`Record of type "${type}" does not end in a rag line: ${JSON.stringify(lastLine)}`);
		}
		const rags = lastLine.match(/\^[\w-]+/g) ?? [];

		const fieldLines = lines.slice(1, lines.length - 1);
		const fields = {};
		let lastKey = null;
		const keyLineRe = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/;
		for (const line of fieldLines) {
			const km = keyLineRe.exec(line);
			if (km) {
				lastKey = km[1];
				fields[lastKey] = km[2];
			} else if (lastKey) {
				fields[lastKey] = `${fields[lastKey]} ${line}`.trim();
			}
		}
		records.push({ type, fields, rags, raw: m[0] });
	}
	return records;
}

function readRn(path) {
	return readFileSync(path, 'utf8');
}

// ---------------------------------------------------------------------------
// Load inputs
// ---------------------------------------------------------------------------

export function loadConfig(dir = D2F_DIR) {
	const source = readRn(join(dir, 'config.rn'));
	const records = parseRecords(source).filter((r) => r.fields.schema === 'd2f/config@1');
	if (records.length !== 1) {
		throw new Error(`Expected exactly one d2f/config@1 record in config.rn, found ${records.length}`);
	}
	const f = records[0].fields;
	const days = Number(f.days);
	const capstoneDay = Number(f.capstone_day);
	if (!Number.isInteger(days) || days < 1) {
		throw new Error(`config.rn: "days" must be a positive integer, got ${JSON.stringify(f.days)}`);
	}
	if (!Number.isInteger(capstoneDay) || capstoneDay !== days + 1) {
		throw new Error(
			`config.rn: "capstone_day" (${f.capstone_day}) must equal days + 1 (${days + 1})`,
		);
	}
	const launchStart = f.launch_start === 'UNSET' ? null : f.launch_start;
	if (launchStart !== null && !/^\d{4}-\d{2}-\d{2}$/.test(launchStart)) {
		throw new Error(`config.rn: "launch_start" must be "UNSET" or an ISO date (YYYY-MM-DD), got ${JSON.stringify(f.launch_start)}`);
	}
	return {
		launchStart,
		tidePeriodBefore: f.tide_period_before ?? null,
		tidePeriodDuring: f.tide_period_during ?? null,
		days,
		capstoneDay,
	};
}

export function loadLaunches(dir = D2F_DIR) {
	const source = readRn(join(dir, 'launches.rn'));
	const records = parseRecords(source).filter((r) => r.fields.schema === 'd2f/launch@1');
	return records.map((r) => {
		const f = r.fields;
		const categoryRaw = f.category;
		const category = categoryRaw === 'capstone' ? 'capstone' : Number(categoryRaw);
		if (category !== 'capstone' && (!Number.isInteger(category) || category < 1)) {
			throw new Error(`launches.rn: record "${f.id}" has invalid category ${JSON.stringify(categoryRaw)}`);
		}
		const index = Number(f.index);
		if (!Number.isInteger(index) || index < 1) {
			throw new Error(`launches.rn: record "${f.id}" has invalid index ${JSON.stringify(f.index)}`);
		}
		return {
			id: f.id,
			category,
			category_name: f.category_name ?? null,
			index,
			title: f.title ?? null,
			tagline: f.tagline ?? null,
			trilogy: f.trilogy ?? null,
			trilogy_slot: f.trilogy_slot ?? null,
			genre: f.genre ?? null,
			status: f.status ?? null,
			notes: f.notes ?? null,
		};
	});
}

// ---------------------------------------------------------------------------
// The Twelve-Days derivation
// ---------------------------------------------------------------------------

/** day(k, i) = k + floor((i - 1) / k), for a category-k record at 1-indexed index i. */
export function dayForCategoryIndex(category, index) {
	return category + Math.floor((index - 1) / category);
}

/** Triangular count: how many works launch on day n under the Twelve-Days rule. */
export function dayTotal(n) {
	return (n * (n + 1)) / 2;
}

/** How many works category k contributes in total: k active days, k works/day. */
export function categoryTotal(k, capstoneDay) {
	return k * (capstoneDay - k);
}

/**
 * Derive day + ordinal for every launch record, and validate the triangular
 * invariant. Throws (refuses to run) on any mismatch, before returning
 * anything the caller could write out.
 */
export function derive(launches, config) {
	const { days, capstoneDay } = config;

	// 1. Unique ids.
	const ids = new Set();
	for (const l of launches) {
		if (ids.has(l.id)) throw new Error(`Duplicate launch id: ${l.id}`);
		ids.add(l.id);
	}

	// 2. Split capstone vs. day-category records.
	const capstoneRecords = launches.filter((l) => l.category === 'capstone');
	const categoryRecords = launches.filter((l) => l.category !== 'capstone');

	if (capstoneRecords.length !== 1) {
		throw new Error(`Expected exactly 1 capstone record, found ${capstoneRecords.length}`);
	}

	// 3. Per-category count and index-contiguity check. (This, together with
	// the per-day check below, implies the aggregate 35/36 totals — checking
	// each category and each day precisely gives a more useful error message
	// than an aggregate mismatch would.)
	const byCategory = new Map();
	for (const l of categoryRecords) {
		if (!byCategory.has(l.category)) byCategory.set(l.category, []);
		byCategory.get(l.category).push(l);
	}
	for (let k = 1; k <= days; k++) {
		const group = byCategory.get(k) ?? [];
		const expected = categoryTotal(k, capstoneDay);
		if (group.length !== expected) {
			throw new Error(
				`Category ${k}: expected ${expected} records (k*(capstoneDay-k) = ${k}*(${capstoneDay}-${k})), found ${group.length}`,
			);
		}
		const indices = group.map((r) => r.index).sort((a, b) => a - b);
		for (let i = 0; i < expected; i++) {
			if (indices[i] !== i + 1) {
				throw new Error(`Category ${k}: index sequence is not contiguous 1..${expected} (got ${indices.join(',')})`);
			}
		}
	}
	// No category numbers outside 1..days should be present.
	for (const cat of byCategory.keys()) {
		if (cat < 1 || cat > days) {
			throw new Error(`Unexpected category ${cat}: expected 1..${days} or "capstone"`);
		}
	}

	// 5. Derive day for every category record.
	const derived = categoryRecords.map((l) => ({ ...l, day: dayForCategoryIndex(l.category, l.index) }));

	// 6. Validate day totals against the triangular formula.
	const byDay = new Map();
	for (const l of derived) {
		if (!byDay.has(l.day)) byDay.set(l.day, []);
		byDay.get(l.day).push(l);
	}
	for (let n = 1; n <= days; n++) {
		const expected = dayTotal(n);
		const actual = (byDay.get(n) ?? []).length;
		if (actual !== expected) {
			throw new Error(`Day ${n}: expected ${expected} launches (triangular n(n+1)/2), found ${actual}`);
		}
	}
	for (const day of byDay.keys()) {
		if (day < 1 || day > days) {
			throw new Error(`Derived an out-of-range day ${day} (expected 1..${days})`);
		}
	}

	// 7. Capstone gets its own fixed day.
	const capstone = { ...capstoneRecords[0], day: capstoneDay };

	// 8. Sort all 36 by (day, category, index) and assign ordinals.
	const all = [...derived, capstone];
	all.sort((a, b) => {
		if (a.day !== b.day) return a.day - b.day;
		const ac = a.category === 'capstone' ? Infinity : a.category;
		const bc = b.category === 'capstone' ? Infinity : b.category;
		if (ac !== bc) return ac - bc;
		return a.index - b.index;
	});
	all.forEach((l, i) => {
		l.ordinal = i + 1;
	});

	if (capstone.ordinal !== categoryRecords.length + 1) {
		throw new Error(`Capstone must be the final ordinal (${categoryRecords.length + 1}), got ${capstone.ordinal}`);
	}

	return all;
}

// ---------------------------------------------------------------------------
// Date resolution (UTC, to stay deterministic across TZs)
// ---------------------------------------------------------------------------

export function resolveDate(launchStart, day) {
	if (launchStart === null) return null;
	const [y, m, d] = launchStart.split('-').map(Number);
	const start = Date.UTC(y, m - 1, d);
	const resolved = new Date(start + (day - 1) * 86400000);
	const yyyy = resolved.getUTCFullYear();
	const mm = String(resolved.getUTCMonth() + 1).padStart(2, '0');
	const dd = String(resolved.getUTCDate()).padStart(2, '0');
	return `${yyyy}-${mm}-${dd}`;
}

// ---------------------------------------------------------------------------
// Deterministic JSON emission
// ---------------------------------------------------------------------------

const RECORD_KEY_ORDER = [
	'id',
	'category',
	'category_name',
	'index',
	'day',
	'ordinal',
	'title',
	'tagline',
	'trilogy',
	'trilogy_slot',
	'genre',
	'status',
	'notes',
	'date',
];

export function toOutput(derivedLaunches, config) {
	const launches = derivedLaunches
		.slice()
		.sort((a, b) => a.ordinal - b.ordinal)
		.map((l) => {
			const date = resolveDate(config.launchStart, l.day);
			const out = {};
			for (const key of RECORD_KEY_ORDER) {
				out[key] = key === 'date' ? date : (l[key] ?? null);
			}
			return out;
		});
	return {
		config: {
			launch_start: config.launchStart ?? 'UNSET',
			tide_period_before: config.tidePeriodBefore,
			tide_period_during: config.tidePeriodDuring,
			days: config.days,
			capstone_day: config.capstoneDay,
		},
		launches,
	};
}

export function run(dir = D2F_DIR) {
	const config = loadConfig(dir);
	const launches = loadLaunches(dir);
	const derived = derive(launches, config);
	const output = toOutput(derived, config);
	const json = `${JSON.stringify(output, null, 2)}\n`;
	writeFileSync(join(dir, 'launches.json'), json);
	return output;
}

// Run when invoked directly (not when imported for tests).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	try {
		run();
		console.log('d2f/spine/derive.mjs: wrote launches.json');
	} catch (err) {
		console.error(`d2f/spine/derive.mjs: refusing to run — ${err.message}`);
		process.exit(1);
	}
}
