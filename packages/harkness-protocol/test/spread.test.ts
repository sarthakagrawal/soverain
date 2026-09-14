import { describe, expect, test } from "bun:test";
import {
  CHANNELS,
  DEFAULT_FLOOR,
  channelMet,
  minimumDistance,
  pairIndices,
  spreadMet,
  type Channel,
  type ChannelReport,
  type PairDistance,
} from "../src/spread.js";

const digest = "a".repeat(64);

function report(over: Partial<ChannelReport> & { channel: Channel }): ChannelReport {
  const { channel, ...rest } = over;
  const base: ChannelReport = {
    method: { channel, version: "1", digest },
    availability: "computed",
    pairs: [],
    minimum: null,
    floor: DEFAULT_FLOOR,
    met: null,
  };
  const merged = { ...base, ...rest };
  return { ...merged, met: channelMet(merged) };
}

function allChannels(each: (c: Channel) => Partial<ChannelReport>): Readonly<Record<Channel, ChannelReport>> {
  const out = {} as Record<Channel, ChannelReport>;
  for (const channel of CHANNELS) out[channel] = report({ channel, ...each(channel) });
  return out;
}

const pair = (a: number, b: number, distance: number): PairDistance => ({ a, b, distance, witnesses: [`${a}~${b}`] });

describe("the headline is the minimum over pairs, not the mean", () => {
  test("returns the least distance", () => {
    expect(minimumDistance([pair(0, 1, 0.9), pair(0, 2, 0.12), pair(1, 2, 0.8)])).toBe(0.12);
  });

  test("one wild pair cannot disguise a close cluster", () => {
    const pairs = [pair(0, 1, 0.02), pair(0, 2, 0.99), pair(1, 2, 0.03)];
    const mean = pairs.reduce((s, p) => s + p.distance, 0) / pairs.length;
    expect(mean).toBeGreaterThan(DEFAULT_FLOOR);
    expect(minimumDistance(pairs)).toBeLessThan(DEFAULT_FLOOR);
  });

  test("no pairs is null, never zero and never one", () => {
    expect(minimumDistance([])).toBeNull();
  });

  // R1: the mutation guard. A metric replaced by any constant, by the mean, or
  // by the maximum must make this suite red.
  test("mutation guard: not a constant, not the mean, not the maximum", () => {
    const low = [pair(0, 1, 0.1), pair(0, 2, 0.4)];
    const high = [pair(0, 1, 0.7), pair(0, 2, 0.8)];
    const a = minimumDistance(low);
    const b = minimumDistance(high);
    expect(a).not.toBe(b);
    expect(a).toBe(0.1);
    expect(b).toBe(0.7);
    const meanLow = (0.1 + 0.4) / 2;
    expect(a).not.toBeCloseTo(meanLow, 10);
    expect(a).not.toBe(0.4);
  });
});

describe("pairIndices", () => {
  test("is every unordered pair", () => {
    expect(pairIndices(1)).toEqual([]);
    expect(pairIndices(2)).toEqual([[0, 1]]);
    expect(pairIndices(3)).toEqual([
      [0, 1],
      [0, 2],
      [1, 2],
    ]);
    expect(pairIndices(8).length).toBe(28);
  });
});

describe("absence is never satisfaction", () => {
  test("a channel with no pairs is null, not met", () => {
    const r = report({ channel: "ragBag" });
    expect(r.met).toBeNull();
  });

  test("an uncomputable channel is false, not skipped", () => {
    const r = report({ channel: "ragBag", availability: "uncomputable" });
    expect(r.met).toBe(false);
  });

  test("a not-applicable channel is null — an absent instrument is not a failure", () => {
    const r = report({ channel: "behavioural", availability: "notApplicable", note: "no tests in project" });
    expect(r.met).toBeNull();
  });

  test("a computed channel at exactly the floor is met", () => {
    const r = report({ channel: "decisionAxis", pairs: [pair(0, 1, DEFAULT_FLOOR)], minimum: DEFAULT_FLOOR });
    expect(r.met).toBe(true);
  });

  test("a computed channel just under the floor is not met", () => {
    const r = report({ channel: "decisionAxis", pairs: [pair(0, 1, 0.09)], minimum: 0.09 });
    expect(r.met).toBe(false);
  });
});

describe("spreadMet over the whole run", () => {
  test("one version is null, because one version has no spread to have", () => {
    const channels = allChannels(() => ({ availability: "notApplicable" as const }));
    expect(spreadMet(1, channels)).toBeNull();
  });

  test("all channels met is met", () => {
    const channels = allChannels(() => ({ pairs: [pair(0, 1, 0.5)], minimum: 0.5 }));
    expect(spreadMet(2, channels)).toBe(true);
  });

  test("one channel under the floor sinks the run", () => {
    const channels = allChannels((c) =>
      c === "ragBag" ? { pairs: [pair(0, 1, 0.01)], minimum: 0.01 } : { pairs: [pair(0, 1, 0.5)], minimum: 0.5 },
    );
    expect(spreadMet(2, channels)).toBe(false);
  });

  test("one uncomputable channel sinks the run even when the others passed", () => {
    const channels = allChannels((c) =>
      c === "behavioural"
        ? { availability: "uncomputable" as const }
        : { pairs: [pair(0, 1, 0.9)], minimum: 0.9 },
    );
    expect(spreadMet(2, channels)).toBe(false);
  });

  test("not-applicable channels are permitted while a computed one carries the run", () => {
    const channels = allChannels((c) =>
      c === "behavioural"
        ? { availability: "notApplicable" as const }
        : { pairs: [pair(0, 1, 0.5)], minimum: 0.5 },
    );
    expect(spreadMet(2, channels)).toBe(true);
  });

  test("every channel absent is null, not a vacuous pass", () => {
    const channels = allChannels(() => ({ availability: "notApplicable" as const }));
    expect(spreadMet(3, channels)).toBeNull();
  });
});

describe("the floor is a lower bound and not a target", () => {
  test("nothing in this module maximizes anything", () => {
    const source = Bun.file(new URL("../src/spread.ts", import.meta.url)).text();
    return source.then((text) => {
      expect(text).not.toContain("Math.max(");
      expect(text).toContain("not a target");
    });
  });
});
