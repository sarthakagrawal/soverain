"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
// Always-start bundle entry for dist/server.js (r3 §2.4, ADR-0010): the extension
// host runs a CJS bundle, where `if (import.meta.main)` has no reliable meaning —
// so this entry starts the server unconditionally. `renown-lsp/src/server.ts`
// keeps its own `import.meta.main` self-start for the bun-run src path.
const server_ts_1 = require("../../../packages/renown-lsp/src/server.ts");
(0, server_ts_1.startLspServer)(process.env).then((c) => process.exit(c));
//# sourceMappingURL=server-main.js.map