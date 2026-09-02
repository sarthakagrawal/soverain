/**
 * Tests for `fleet hue-report` (ADR-0047 Track J).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ahapJson, chordJson, run, type Verdict } from "../src/hue-report.ts";

const VERDICTS: readonly Verdict[] = ["pass", "fail", "blocked", "merged"];

const dirs: string[] = [];
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "soverain-fleet-hue-report-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function captureStdout(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
  const originalOut = process.stdout.write.bind(process.stdout);
  const originalErr = process.stderr.write.bind(process.stderr);
  let out = "";
  let err = "";
  process.stdout.write = ((chunk: string | Uint8Array) => {
    out += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    err += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;
  try {
    const code = await fn();
    return { code, out, err };
  } finally {
    process.stdout.write = originalOut;
    process.stderr.write = originalErr;
  }
}

interface AhapEventShape {
  readonly Event: {
    readonly Time: number;
    readonly EventType: string;
    readonly EventDuration?: number;
    readonly EventParameters: readonly { readonly ParameterID: string; readonly ParameterValue: number }[];
  };
}

interface AhapShape {
  readonly Version: number;
  readonly Pattern: readonly AhapEventShape[];
}

interface ChordShape {
  readonly schema: string;
  readonly verdict: string;
  readonly notes: readonly { readonly midi: number; readonly durationSeconds: number }[];
}

describe("fleet hue-report", () => {
  for (const verdict of VERDICTS) {
    test(`--verdict ${verdict} writes a valid AHAP file and a chord file`, async () => {
      const outDir = scratchDir();
      const { code } = await captureStdout(() => run(["--verdict", verdict, "--out-dir", outDir]));
      expect(code).toBe(0);

      const ahapText = readFileSync(join(outDir, `${verdict}.ahap`), "utf8");
      expect(ahapText).toContain('"Version": 1.0,'); // the literal decimal, not JSON.stringify's "1"
      const ahap = JSON.parse(ahapText) as AhapShape;
      expect(ahap.Version).toBe(1);
      expect(ahap.Pattern.length).toBeGreaterThan(0);
      for (const event of ahap.Pattern) {
        expect(["HapticTransient", "HapticContinuous"]).toContain(event.Event.EventType);
        expect(event.Event.EventParameters.map((p) => p.ParameterID).sort()).toEqual(["HapticIntensity", "HapticSharpness"]);
        if (event.Event.EventType === "HapticContinuous") expect(typeof event.Event.EventDuration).toBe("number");
      }

      const chordText = readFileSync(join(outDir, `${verdict}.chord.json`), "utf8");
      const chord = JSON.parse(chordText) as ChordShape;
      expect(chord.verdict).toBe(verdict);
      expect(chord.notes.length).toBeGreaterThan(0);
      for (const note of chord.notes) {
        expect(note.midi).toBeGreaterThanOrEqual(0);
        expect(note.midi).toBeLessThanOrEqual(127);
        expect(note.durationSeconds).toBeGreaterThan(0);
      }
    });
  }

  test("every verdict has a distinct haptic rhythm (event count or type sequence)", () => {
    const shapes = VERDICTS.map((verdict) => {
      const ahap = JSON.parse(ahapJson(verdict)) as AhapShape;
      return ahap.Pattern.map((e) => e.Event.EventType).join(",");
    });
    expect(new Set(shapes).size).toBe(VERDICTS.length);
  });

  test("every verdict has a distinct chord (note set)", () => {
    const chords = VERDICTS.map((verdict) => {
      const chord = JSON.parse(chordJson(verdict)) as ChordShape;
      return chord.notes.map((n) => n.midi).join(",");
    });
    expect(new Set(chords).size).toBe(VERDICTS.length);
  });

  test("byte-deterministic: the same verdict writes byte-identical files on every run", async () => {
    const outDir = scratchDir();
    await run(["--verdict", "pass", "--out-dir", outDir]);
    const firstAhap = readFileSync(join(outDir, "pass.ahap"), "utf8");
    const firstChord = readFileSync(join(outDir, "pass.chord.json"), "utf8");
    await run(["--verdict", "pass", "--out-dir", outDir]);
    expect(readFileSync(join(outDir, "pass.ahap"), "utf8")).toBe(firstAhap);
    expect(readFileSync(join(outDir, "pass.chord.json"), "utf8")).toBe(firstChord);
  });

  test("--json reports the paths it wrote", async () => {
    const outDir = scratchDir();
    const { code, out } = await captureStdout(() => run(["--verdict", "merged", "--out-dir", outDir, "--json"]));
    expect(code).toBe(0);
    const result = JSON.parse(out) as { ok: boolean; verdict: string; ahapPath: string; chordPath: string };
    expect(result.ok).toBe(true);
    expect(result.verdict).toBe("merged");
    expect(result.ahapPath).toContain("merged.ahap");
    expect(result.chordPath).toContain("merged.chord.json");
  });

  test("an invalid --verdict is a usage error", async () => {
    const { code, err } = await captureStdout(() => run(["--verdict", "yolo"]));
    expect(code).toBe(2);
    expect(err).toContain("--verdict must be one of");
  });

  test("a missing --verdict is a usage error", async () => {
    const { code } = await captureStdout(() => run([]));
    expect(code).toBe(2);
  });

  test("--help prints usage and exits 0", async () => {
    const { code, out } = await captureStdout(() => run(["--help"]));
    expect(code).toBe(0);
    expect(out).toContain("fleet hue-report");
  });
});
