import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { encode } from '../src/renown.ts';

const input = JSON.parse(await Bun.stdin.text());
const root = await realpath(resolve(import.meta.dir, '..'));
for (const record of input) {
  if (!/^(corpus|records|demo)\/[a-z0-9/-]+\.rn$/.test(record.path)) throw new Error('Invalid authoring path.');
  const path = resolve(root, record.path);
  await mkdir(dirname(path), { recursive: true });
  if (!(await realpath(dirname(path))).startsWith(root + '/')) throw new Error('Symlink escape.');
  await writeFile(path, encode(record.value, record.rag));
}
