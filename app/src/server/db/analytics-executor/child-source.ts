/**
 * Code of the isolated query process, run as `node --no-warnings -e <code> <dbPath> <maxFetch>`.
 * Kept as a string so no separate file can be missed by a bundler. Line-delimited JSON on
 * stdin (requests) and stdout (replies).
 *
 * Why a process and not a worker thread (ADR-005 3.3 assumed a worker): node:sqlite runs
 * sqlite3_step natively, and `Worker.terminate()` cannot interrupt native code; a runaway
 * recursive CTE keeps the thread spinning forever and even blocks process exit (verified on
 * Node 24.22.1). A child process can be killed.
 *
 * Defence in depth: read-only connection, `query_only`, and an authorizer that allows only
 * read, select, function and recursive actions. Rows are capped here too, so an unwrapped
 * runaway query cannot flood memory. Size is capped as well: SQLite refuses any string or blob
 * over MAX_CELL characters, and a reply whose serialised rows exceed MAX_REPLY characters becomes
 * an error, so one query cannot send hundreds of MB to the app, the model or the browser.
 */
export const MAX_CELL = 100_000;
export const MAX_REPLY = 1_000_000;
export const CHILD_SOURCE = `
const readline = require('node:readline');
const { DatabaseSync, constants } = require('node:sqlite');
const dbPath = process.argv[1];
const MAX_FETCH = Number(process.argv[2]);
const MAX_CELL = Number(process.argv[3]);
const MAX_REPLY = Number(process.argv[4]);
let db = null;
let openError = null;
try {
  db = new DatabaseSync(dbPath, { readOnly: true, timeout: 5000, limits: { length: MAX_CELL } });
  db.exec('PRAGMA query_only = ON');
  const allowed = new Set([constants.SQLITE_READ, constants.SQLITE_SELECT, constants.SQLITE_FUNCTION, constants.SQLITE_RECURSIVE]);
  db.setAuthorizer((action) => (allowed.has(action) ? constants.SQLITE_OK : constants.SQLITE_DENY));
} catch (e) {
  openError = e instanceof Error ? e.message : String(e);
}
const plain = (v) => (v instanceof Uint8Array ? '[blob ' + v.byteLength + ' bytes]' : typeof v === 'bigint' ? Number(v) : v);
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
const tooLarge = 'Result too large (over ' + MAX_REPLY + ' characters); aggregate or select fewer columns';
const rl = readline.createInterface({ input: process.stdin });
rl.on('close', () => process.exit(0));
rl.on('line', (line) => {
  const msg = JSON.parse(line);
  if (openError !== null) return send({ id: msg.id, status: 'error', errorText: openError });
  try {
    const stmt = db.prepare(msg.sql);
    stmt.setReturnArrays(true);
    const columns = stmt.columns().map((c) => c.name);
    const rows = [];
    let size = 0;
    for (const r of stmt.iterate()) {
      const row = r.map(plain);
      size += JSON.stringify(row).length;
      if (size > MAX_REPLY) return send({ id: msg.id, status: 'error', errorText: tooLarge });
      rows.push(row);
      if (rows.length >= MAX_FETCH) break;
    }
    send({ id: msg.id, status: 'ok', columns, rows });
  } catch (e) {
    send({ id: msg.id, status: 'error', errorText: e instanceof Error ? e.message : String(e) });
  }
});
`;
