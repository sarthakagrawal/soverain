/**
 * Uniform gutter: every interior line carries the star.
 * @param value the input
 * @returns one more
 */
export function increment(value: number): number {
  return value + 1;
}

/*
 * Non-uniform gutter: the line after this one drops the star,
so no interior line of this block sheds a gutter.
 */
export function decrement(value: number): number {
  return value - 1;
}
