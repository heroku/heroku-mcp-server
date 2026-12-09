/**
 * Prepares SQL for `pg:psql --command`, which passes it to the local `psql` as `psql -c`.
 */

/**
 * Joins a multi-line query into one line, because the Heroku CLI REPL reads one command per line.
 *
 * A `--` comment runs to the end of its line, so once the lines are joined it would comment out
 * everything after it: `DELETE FROM users -- stale\nWHERE id = 1` would delete every row. Multi-line
 * SQL containing `--` is therefore refused, even inside a string literal, which errs toward refusing.
 *
 * @param sql - The SQL as the caller sent it.
 * @param tool - The tool name, for the error message.
 * @returns The SQL on a single line.
 * @throws {Error} If the SQL spans several lines and contains `--`.
 */
export function toSingleLine(sql: string, tool: string): string {
  if (!sql.includes('\n')) {
    return sql;
  }
  if (sql.includes('--')) {
    throw new Error(
      `${tool} joins the lines of a multi-line query with spaces, so a "--" comment would comment out the rest of the query. Remove the comment or use /* ... */.`
    );
  }
  return sql.replaceAll('\n', ' ');
}

/**
 * Refuses a `pg_psql` command that psql would run as a meta-command. `pg:psql` runs the local
 * `psql`, so `\! rm -rf ~` would run a shell command with the user's permissions. `psql -c` runs a
 * meta-command only when the string starts with a backslash, and SQL never does.
 *
 * @param command - The value passed to `pg:psql --command`.
 * @throws {Error} If the command starts with a backslash.
 */
export function assertNoMetaCommand(command: string): void {
  if (command.trimStart().startsWith('\\')) {
    throw new Error(
      'pg_psql does not run psql meta-commands (commands starting with "\\"), because some run on your machine rather than the database. To inspect schema, use pg_query on information_schema or pg_catalog.'
    );
  }
}
