// d2f/spine/derive.test.mjs
//
// Runnable by both `node --test` and `bun test`: plain node:test / node:assert
// imports only, no bun-only API. Written before spine/derive.mjs's logic was
// finalized (TDD) and kept as the executable proof of the Twelve-Days formula.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
	dayForCategoryIndex,
	dayTotal,
	categoryTotal,
	loadConfig,
	loadLaunches,
	derive,
	resolveDate,
	toOutput,
	run,
} from './derive.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const D2F_DIR = join(__dirname, '..');

// ---------------------------------------------------------------------------
// The formula itself, proven against Sarthak's stated table
// ---------------------------------------------------------------------------

test('day totals match the stated triangular sequence 1, 3, 6, 10, 15 (sum 35)', () => {
	const totals = [1, 2, 3, 4, 5].map(dayTotal);
	assert.deepEqual(totals, [1, 3, 6, 10, 15]);
	assert.equal(totals.reduce((a, b) => a + b, 0), 35);
});

test('category totals match the stated sequence 5, 8, 9, 8, 5 (sum 35), with capstone_day=6', () => {
	const totals = [1, 2, 3, 4, 5].map((k) => categoryTotal(k, 6));
	assert.deepEqual(totals, [5, 8, 9, 8, 5]);
	assert.equal(totals.reduce((a, b) => a + b, 0), 35);
});

test('dayForCategoryIndex reproduces every concrete (category, index) -> day mapping in the draft', () => {
	// Category 1 (primifestos): index i -> day i.
	for (let i = 1; i <= 5; i++) {
		assert.equal(dayForCategoryIndex(1, i), i);
	}
	// Category 2 (OSS): idx 1,2 -> day2; 3,4 -> day3; 5,6 -> day4; 7,8 -> day5.
	assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((i) => dayForCategoryIndex(2, i)), [2, 2, 3, 3, 4, 4, 5, 5]);
	// Category 3 (art): idx 1-3 -> day3; 4-6 -> day4; 7-9 -> day5.
	assert.deepEqual(
		[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => dayForCategoryIndex(3, i)),
		[3, 3, 3, 4, 4, 4, 5, 5, 5],
	);
	// Category 4 (companies): idx 1-4 -> day4; 5-8 -> day5.
	assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((i) => dayForCategoryIndex(4, i)), [4, 4, 4, 4, 5, 5, 5, 5]);
	// Category 5 (institutions): idx 1-5 -> day5.
	assert.deepEqual([1, 2, 3, 4, 5].map((i) => dayForCategoryIndex(5, i)), [5, 5, 5, 5, 5]);
});

// ---------------------------------------------------------------------------
// Against the real launches.rn / config.rn
// ---------------------------------------------------------------------------

test('loadConfig reads config.rn: days=5, capstone_day=6, launch_start=UNSET by default', () => {
	const config = loadConfig(D2F_DIR);
	assert.equal(config.days, 5);
	assert.equal(config.capstoneDay, 6);
	assert.equal(config.launchStart, null); // UNSET -> null
});

test('loadLaunches reads exactly 36 records from launches.rn', () => {
	const launches = loadLaunches(D2F_DIR);
	assert.equal(launches.length, 36);
});

test('derive: day totals are 1, 3, 6, 10, 15 and sum to 35, plus 1 capstone on day 6 (36 total)', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);
	assert.equal(derived.length, 36);

	const byDay = new Map();
	for (const l of derived) byDay.set(l.day, (byDay.get(l.day) ?? 0) + 1);
	assert.deepEqual(
		[1, 2, 3, 4, 5].map((n) => byDay.get(n)),
		[1, 3, 6, 10, 15],
	);
	assert.equal([1, 2, 3, 4, 5].reduce((sum, n) => sum + byDay.get(n), 0), 35);
	assert.equal(byDay.get(6), 1); // capstone alone on day 6
});

test('derive: category totals are 5, 8, 9, 8, 5, summing to 35', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);

	const byCategory = new Map();
	for (const l of derived) {
		if (l.category === 'capstone') continue;
		byCategory.set(l.category, (byCategory.get(l.category) ?? 0) + 1);
	}
	assert.deepEqual(
		[1, 2, 3, 4, 5].map((k) => byCategory.get(k)),
		[5, 8, 9, 8, 5],
	);
});

test('derive: every trilogy has exactly one of each slot (now/experimental/future) on days 3, 4, 5', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);

	const art = derived.filter((l) => l.category === 3);
	assert.equal(art.length, 9);

	const trilogies = ['crux', 'eridanus', 'octans'];
	const slots = ['now', 'experimental', 'future'];
	const slotToDay = { now: 3, experimental: 4, future: 5 };

	for (const trilogy of trilogies) {
		const works = art.filter((l) => l.trilogy === trilogy);
		assert.equal(works.length, 3, `${trilogy} should have exactly 3 works`);
		for (const slot of slots) {
			const matches = works.filter((l) => l.trilogy_slot === slot);
			assert.equal(matches.length, 1, `${trilogy}/${slot} should have exactly 1 work`);
			assert.equal(matches[0].day, slotToDay[slot], `${trilogy}/${slot} should land on day ${slotToDay[slot]}`);
		}
	}
});

test('derive: exactly two unnamed OSS slots, on day 4 and day 5', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);

	const unnamedOss = derived.filter((l) => l.category === 2 && l.status === 'unnamed');
	assert.equal(unnamedOss.length, 2);
	const days = unnamedOss.map((l) => l.day).sort();
	assert.deepEqual(days, [4, 5]);
});

test('derive: capstone is ordinal 36 on day 6', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);

	const capstone = derived.find((l) => l.category === 'capstone');
	assert.ok(capstone);
	assert.equal(capstone.ordinal, 36);
	assert.equal(capstone.day, 6);
	assert.equal(capstone.id, 'capstone-circumpolar-is');
});

test('derive: ordinals are exactly 1..36 with no gaps or duplicates', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);

	const ordinals = derived.map((l) => l.ordinal).sort((a, b) => a - b);
	assert.deepEqual(ordinals, Array.from({ length: 36 }, (_, i) => i + 1));
});

// ---------------------------------------------------------------------------
// Invariant refusal
// ---------------------------------------------------------------------------

test('derive: refuses (throws) when a category total is wrong', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	// Drop one category-1 record to break its total (5 -> 4).
	const broken = launches.filter((l) => l.id !== 'primifesto-creative-sovereignty');
	assert.throws(() => derive(broken, config), /Category 1/);
});

test('derive: refuses (throws) when a duplicate id exists', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const dup = [...launches, { ...launches[0] }];
	assert.throws(() => derive(dup, config), /Duplicate launch id/);
});

test('derive: refuses (throws) when there is not exactly one capstone', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const noCapstone = launches.filter((l) => l.category !== 'capstone');
	assert.throws(() => derive(noCapstone, config), /capstone/i);
});

// ---------------------------------------------------------------------------
// Dates: UNSET vs. set
// ---------------------------------------------------------------------------

test('launch_start: UNSET yields no dates and no error', () => {
	const config = loadConfig(D2F_DIR);
	assert.equal(config.launchStart, null);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);
	const output = toOutput(derived, config);
	assert.equal(output.config.launch_start, 'UNSET');
	for (const l of output.launches) {
		assert.equal(l.date, null);
	}
});

test('resolveDate: null launch_start always resolves to null', () => {
	assert.equal(resolveDate(null, 1), null);
	assert.equal(resolveDate(null, 6), null);
});

test('resolveDate: a set launch_start advances by (day - 1) calendar days, in UTC', () => {
	assert.equal(resolveDate('2026-10-05', 1), '2026-10-05');
	assert.equal(resolveDate('2026-10-05', 2), '2026-10-06');
	assert.equal(resolveDate('2026-10-05', 5), '2026-10-09');
	assert.equal(resolveDate('2026-10-05', 6), '2026-10-10');
});

test('a set launch_start flows through toOutput to every record, capstone included', () => {
	const config = { ...loadConfig(D2F_DIR), launchStart: '2026-10-05' };
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);
	const output = toOutput(derived, config);

	const day1 = output.launches.find((l) => l.ordinal === 1);
	assert.equal(day1.date, '2026-10-05');
	const capstone = output.launches.find((l) => l.id === 'capstone-circumpolar-is');
	assert.equal(capstone.date, '2026-10-10');
});

// ---------------------------------------------------------------------------
// Determinism
// ---------------------------------------------------------------------------

test('run() output is byte-identical across two runs against the same inputs', () => {
	const tmpA = mkdtempSync(join(tmpdir(), 'd2f-derive-a-'));
	const tmpB = mkdtempSync(join(tmpdir(), 'd2f-derive-b-'));
	try {
		const configRn = readFileSync(join(D2F_DIR, 'config.rn'), 'utf8');
		const launchesRn = readFileSync(join(D2F_DIR, 'launches.rn'), 'utf8');
		writeFileSync(join(tmpA, 'config.rn'), configRn);
		writeFileSync(join(tmpA, 'launches.rn'), launchesRn);
		writeFileSync(join(tmpB, 'config.rn'), configRn);
		writeFileSync(join(tmpB, 'launches.rn'), launchesRn);

		run(tmpA);
		// Small delay is unnecessary — determinism must hold even run back to back.
		run(tmpB);

		const outA = readFileSync(join(tmpA, 'launches.json'), 'utf8');
		const outB = readFileSync(join(tmpB, 'launches.json'), 'utf8');
		assert.equal(outA, outB);

		// And running twice into the SAME directory is also byte-identical.
		run(tmpA);
		const outA2 = readFileSync(join(tmpA, 'launches.json'), 'utf8');
		assert.equal(outA, outA2);
	} finally {
		rmSync(tmpA, { recursive: true, force: true });
		rmSync(tmpB, { recursive: true, force: true });
	}
});

test('output has a stable, fixed key order per launch record', () => {
	const config = loadConfig(D2F_DIR);
	const launches = loadLaunches(D2F_DIR);
	const derived = derive(launches, config);
	const output = toOutput(derived, config);
	const expectedKeys = [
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
	for (const l of output.launches) {
		assert.deepEqual(Object.keys(l), expectedKeys);
	}
});

// ---------------------------------------------------------------------------
// Recorded inconsistencies stay visible in the data, not silently fixed
// ---------------------------------------------------------------------------

test('the soverain3 naming collision is recorded on both records, not resolved away', () => {
	const launches = loadLaunches(D2F_DIR);
	const ossSoverain3 = launches.find((l) => l.id === 'oss-soverain3');
	const institutionSoverain3 = launches.find((l) => l.id === 'institution-soverain3');
	assert.ok(ossSoverain3);
	assert.ok(institutionSoverain3);
	assert.equal(ossSoverain3.title, 'soverain3');
	assert.equal(institutionSoverain3.title, 'soverain3');
});

test('the octans "nested"/"shore" ambiguity is recorded as draft-title with both names in notes', () => {
	const launches = loadLaunches(D2F_DIR);
	const nested = launches.find((l) => l.id === 'art-octans-experimental');
	assert.ok(nested);
	assert.equal(nested.status, 'draft-title');
	assert.match(nested.notes, /shore/);
});
