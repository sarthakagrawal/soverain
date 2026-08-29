/**
 * `@soverain/reckon` — the single seam through which reckon names Writ.
 *
 * Reckon is a strict consumer: it never runs Git itself and never keeps its own
 * log. It needs exactly six things from Writ — open a library, commit named
 * paths, read a blob, describe a desk, read desk history, and snapshot a desk
 * at a revision — and this module is the only place any of them is named.
 *
 * The import is `@soverain/writ-core`'s package root, which is writ-core's
 * guarded m4 contract surface (`src/index.ts`); reckon never touches
 * `src/vnext.ts`, the surface under active redesign, and never deep-imports.
 * Keeping the six names in one module means a change to writ's public surface
 * lands in one file rather than three.
 *
 * NOTE for anyone whose build cannot find these names: this workspace also
 * carries hand-written fallback stubs at the repository root
 * (`node_modules/@soverain/*`), and the writ-core stub redirects the package
 * name to `vnext.js`, where none of these six exist. Packages avoid the stub by
 * carrying their own `node_modules/@soverain/<name>` symlink to the real
 * package, which is what `products/reckon/node_modules/@soverain/` does and
 * what every sibling package does.
 */
export {
  commitPaths,
  desk,
  deskHistory,
  openLibrary,
  readBlobText,
  snapshotDeskAt,
  systemGitRunner,
} from "@soverain/writ-core";

export type {
  DeskDefinition,
  Library,
  SnapshotOutcome,
  WritMessage,
} from "@soverain/writ-core";
