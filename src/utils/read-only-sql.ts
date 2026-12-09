/**
 * Guards for `pg_query`, the read-only counterpart to `pg_psql`.
 *
 * The query runs inside `BEGIN READ ONLY`, so Postgres itself rejects INSERT, UPDATE, DELETE,
 * DDL, `SELECT ... FOR UPDATE`, sequence changes and writes in data-modifying CTEs, and it rejects
 * switching the transaction back to read-write once a query has run. The checks here close the
 * gaps a read-only transaction leaves open:
 *
 * - One statement only. `pg:psql --command` sends the whole string as one multi-statement query,
 *   so `SELECT 1; COMMIT; DROP TABLE users` would end the read-only transaction and run the DROP.
 * - Only statements that read: SELECT, WITH, SHOW, EXPLAIN, TABLE and VALUES. This also rules out
 *   psql meta-commands such as `\!`, which run on the user's machine rather than the database.
 * - No functions whose effects a read-only transaction does not stop: ending other sessions,
 *   resetting statistics, `dblink` (which commits on its own connection) and functions that run a
 *   query passed in as a string, which could rebuild a blocked name by concatenation.
 *
 * Function names are matched anywhere in the text, including inside string literals and quoted
 * identifiers, so a query that merely mentions one is rejected too. That errs toward refusing.
 * Unicode-escaped identifiers (`U&"..."`) are refused because they could spell a blocked name.
 *
 * What remains: a function already defined in the user's database can call anything internally.
 * Its writes are still blocked by the read-only transaction, but its non-transactional effects
 * (for example `pg_terminate_backend`) are not.
 */

const READ_ONLY_STATEMENT_PATTERN = /^(?:select|with|show|explain|table|values)\b/i;

const UNICODE_ESCAPE_IDENTIFIER_PATTERN = /\bu&["']/i;

const BLOCKED_FUNCTION_PATTERN = new RegExp(
  String.raw`\b(?:` +
    [
      // Ends or cancels other sessions.
      'pg_terminate_backend',
      'pg_cancel_backend',
      // Clears statistics, which can't be recovered.
      String.raw`pg_stat_reset\w*`,
      String.raw`\w*pg_stat_statements_reset`,
      // Run SQL on another connection, which commits independently.
      String.raw`dblink\w*`,
      String.raw`pg_background\w*`,
      // Run a query passed in as a string.
      String.raw`query_to_xml\w*`,
      String.raw`cursor_to_xml\w*`,
      'ts_stat',
      String.raw`crosstab\w*`,
      'connectby',
      // Server administration.
      'pg_reload_conf',
      'pg_rotate_logfile',
      'pg_switch_wal',
      'pg_create_restore_point',
      'pg_promote',
      'pg_logical_emit_message',
      String.raw`pg_\w*replication_slot\w*`
    ].join('|') +
    String.raw`)\b`,
  'i'
);

/**
 * Validates a query for `pg_query` and wraps it in a read-only transaction.
 *
 * @param sql - The query, already on a single line.
 * @returns The SQL to pass to `pg:psql --command`.
 * @throws {Error} If the query isn't a single read-only statement or calls a blocked function.
 */
export function toReadOnlyQuery(sql: string): string {
  const statement = sql.trim().replace(/;\s*$/, '').trim();

  if (!statement) {
    throw new Error('pg_query needs a SQL query.');
  }
  if (statement.includes(';')) {
    throw new Error(
      'pg_query runs a single statement, and the query contains a ";" (also refused inside strings and comments). Run each statement separately.'
    );
  }
  if (!READ_ONLY_STATEMENT_PATTERN.test(statement)) {
    throw new Error(
      'pg_query only runs statements that start with SELECT, WITH, SHOW, EXPLAIN, TABLE or VALUES. Use pg_psql for statements that change data or schema.'
    );
  }
  if (UNICODE_ESCAPE_IDENTIFIER_PATTERN.test(statement)) {
    throw new Error('pg_query does not accept Unicode-escaped identifiers or strings (U&"...").');
  }
  const blocked = BLOCKED_FUNCTION_PATTERN.exec(statement);
  if (blocked) {
    throw new Error(
      `pg_query does not run ${blocked[0]}, because its effects aren't stopped by a read-only transaction. Use pg_psql, after confirming with the user.`
    );
  }

  return `BEGIN READ ONLY; ${statement}`;
}
