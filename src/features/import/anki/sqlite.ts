import initSqlJs, { type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';

let sqlPromise: Promise<SqlJsStatic> | null = null;

/** Loads the SQLite WebAssembly build once (only when an import starts). */
export function loadSqlJs(): Promise<SqlJsStatic> {
  sqlPromise ??= initSqlJs({ locateFile: () => wasmUrl }).catch((err: unknown) => {
    sqlPromise = null;
    throw err;
  });
  return sqlPromise;
}
