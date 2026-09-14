import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const supplied = process.env.SOVERAIN2_ROOT;
if (!supplied) throw new Error('SOVERAIN2_ROOT is required; no independent stack is permitted.');
export const authorityRoot = realpathSync(supplied);
const require = createRequire(join(authorityRoot, 'package.json'));
const load = (name: string) => import(pathToFileURL(require.resolve(name)).href);
export const core: typeof import('@soverain/renown-core') = await load('@soverain/renown-core');
export const index: typeof import('@soverain/renown-index') = await load('@soverain/renown-index');
export const trellis = await load('@soverain/trellis-core');
export const environment = index.EMPTY_ENVIRONMENT;
