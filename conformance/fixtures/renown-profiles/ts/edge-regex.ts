const re = /ab+c/;
const url = "https://example.com/path"; // `//` inside a string stays opaque
const tricky = /\/\/ not a comment/;
const commentish = "/* not a block comment */";
const chained = 12 / 3 / 2; // division after a number
const arr = [8, 4];
const byIndex = arr[0] / arr[1]; // division after `]`
function measure(): number {
  return 6;
}
const byCall = measure() / 3; // division after `)`
export const total =
  chained + byIndex + byCall + re.source.length + tricky.source.length + url.length + commentish.length;
