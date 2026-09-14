import { mkdir, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve(import.meta.dir, '..');
await mkdir(resolve(root, 'dist'), { recursive: true });
const result = await Bun.build({ entrypoints: [resolve(root, 'web/app.ts')], outdir: resolve(root, 'dist'), target: 'browser', minify: true });
if (!result.success) throw new AggregateError(result.logs, 'Interface build failed.');
await copyFile(resolve(root, 'web/index.html'), resolve(root, 'dist/index.html'));
await copyFile(resolve(root, 'web/app.css'), resolve(root, 'dist/app.css'));
