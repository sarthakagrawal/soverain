// Verification-only shim: bun:sqlite is unavailable in this sandbox (no
// network egress to install bun). node:sqlite's DatabaseSync has an
// equivalent-enough surface (prepare/get/all/run/exec/close) for
// store.ts's needs; this adds the one thing it lacks, a transaction()
// helper, so a scratch copy of store.ts can run unmodified against it.
// Never imported by the committed store.ts -- production runs on bun.
import { DatabaseSync } from "node:sqlite";

export class Database {
  #db;
  constructor(path, _options) {
    this.#db = new DatabaseSync(path);
  }
  exec(sql) {
    return this.#db.exec(sql);
  }
  prepare(sql) {
    return this.#db.prepare(sql);
  }
  transaction(fn) {
    const db = this.#db;
    return (...args) => {
      db.exec("BEGIN");
      try {
        const result = fn(...args);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    };
  }
  close() {
    this.#db.close();
  }
}
