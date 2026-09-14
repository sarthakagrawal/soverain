import { expect, test } from 'bun:test';
import fc from 'fast-check';
import { encode, decode, validate, type Value } from '../src/renown.ts';

test('fifteen and sixteen direct words differ', () => {
  expect(validate('{<' + 'word '.repeat(15) + '>}').maximum).toBe(15);
  expect(() => validate('{<' + 'word '.repeat(16) + '>}')).toThrow('Fifteen-unit');
  expect(validate('{<' + '{<word >}'.repeat(15) + '>}').maximum).toBe(15);
  expect(() => validate('{<' + '{<word >}'.repeat(16) + '>}')).toThrow('Fifteen-unit');
});
test('rag occurrences and recursive meta-rags each count', () => {
  expect(() => validate('{<' + 'word '.repeat(15) + '^tag >}')).toThrow();
  expect(validate('{<x ^wink(kind,friendly(platonic))>}').maximum).toBeLessThanOrEqual(3);
  expect(() => validate('{<x ^wink(' + Array.from({ length: 15 }, (_, i) => 'child' + i).join(',') + ')>}')).toThrow();
});
test('literal punctuation, whitespace, backslashes and Unicode survive nesting', () => {
  const samples = [' hello  world\n\t', 'a\\^b \\{<c>} \\', '^consent(approved) {<bad>} \\>}', '你好，世界！ العربية é 👨‍👩‍👦', '', 'word '.repeat(5000)];
  for (const text of samples) expect(decode(encode(text))).toBe(text);
  fc.assert(fc.property(fc.string({ unit: 'grapheme', maxLength: 200 }), text => expect(decode(encode(text))).toBe(text)), { numRuns: 250 });
});
test('structured data preserves values without a persistent JSON mirror', () => {
  fc.assert(fc.property(fc.jsonValue(), value => { const input = JSON.parse(JSON.stringify(value)) as Value; expect(decode(encode(input))).toEqual(input); }), { numRuns: 70 });
});
test('parent flattened text does not overcount children', () => {
  expect(validate('{<one {<' + 'word '.repeat(15) + '>} two ^claim>}').maximum).toBe(15);
  expect(() => validate('unbounded text {<hi>}')).toThrow();
});
