import { describe, expect, test } from "bun:test";

const {
  normalizeTranscript,
  parseNativeEvent,
  ragEditForSign,
  sequenceDepthAt,
  sequenceEditForSnap,
  speechPrefixAt,
} = await import("../src/multimodal-input.js");

describe("multimodal Renown editor transactions", () => {
  test("snap toggles the innermost sequence without losing outer nesting", () => {
    const source = "{<outer {<inner>} still outer";
    expect(sequenceDepthAt(source, source.length)).toBe(1);
    expect(sequenceEditForSnap(source, source.length)).toEqual({
      start: source.length,
      end: source.length,
      text: ">}",
      cursor: source.length + 2,
      kind: "close-sequence",
    });

    const prose = "A fresh thought";
    expect(sequenceEditForSnap(prose, prose.length).text).toBe("{<");
  });

  test("escaped delimiters do not change gesture scope", () => {
    const escaped = "\\{< literal opener";
    expect(sequenceDepthAt(escaped, escaped.length)).toBe(0);
  });

  test("a taught sign inserts one direct rag only inside an open sequence", () => {
    const source = "{<This is the claim";
    expect(ragEditForSign(source, source.length, "central-claim")).toEqual({
      start: source.length,
      end: source.length,
      text: " ^central-claim",
      cursor: source.length + " ^central-claim".length,
      kind: "insert-rag",
    });
    expect(ragEditForSign("No sequence", 11, "central-claim")).toBeNull();
    expect(ragEditForSign(source, source.length, "Not Valid")).toBeNull();
  });

  test("partial dictation gets a stable boundary prefix and normalized spacing", () => {
    expect(speechPrefixAt("{<", 2)).toBe("");
    expect(speechPrefixAt("{<Already", 9)).toBe(" ");
    expect(normalizeTranscript("  This   is\n immediate. ")).toBe("This is immediate.");
  });

  test("native events are closed and malformed helper output is ignored", () => {
    expect(parseNativeEvent('{"type":"speech","segment":3,"text":"Hello","final":false}')).toEqual({
      type: "speech",
      segment: 3,
      text: "Hello",
      final: false,
    });
    expect(parseNativeEvent('{"type":"snap","eventId":"snap-1"}')).toEqual({ type: "snap", eventId: "snap-1" });
    expect(parseNativeEvent('{"type":"sign-start","eventId":"sign-1"}')).toEqual({ type: "sign-start", eventId: "sign-1" });
    expect(parseNativeEvent('{"type":"sign-segment","eventId":"sign-1","kind":"sign","mediaPath":"/tmp/sign.mp4","features":[[1,2]],"quality":0.9}')).toEqual({
      type: "sign-segment",
      eventId: "sign-1",
      kind: "sign",
      mediaPath: "/tmp/sign.mp4",
      features: [[1, 2]],
      quality: 0.9,
    });
    expect(parseNativeEvent('{"type":"sign-segment","eventId":"bad","kind":"sign","mediaPath":"/tmp/sign.mp4","features":[],"quality":0.9}')).toBeNull();
    expect(parseNativeEvent("not json")).toBeNull();
  });
});
