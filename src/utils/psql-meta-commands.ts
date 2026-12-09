import { readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Guards for `pg_psql` against psql meta-commands that act on the user's machine instead of the
 * database. `pg:psql` runs the local `psql` binary, so `\! rm -rf ~` would run a shell command
 * with the user's permissions, and a prompt injection could ask for exactly that.
 *
 * - `--command` is passed as `psql -c`, which runs a meta-command only when the string starts
 *   with a backslash. SQL never does, so any leading backslash is refused.
 * - `--file` is passed as `psql -f`, where a meta-command can appear on any line. SQL files use
 *   harmless ones such as `\set` and `\echo`, so only the dangerous ones are refused.
 */

/**
 * Meta-commands that run a shell command, read or write local files, run another file, connect
 * somewhere else, or wait for input. The lookahead keeps `\g` from matching `\gset`, `\c` from
 * matching `\conninfo` and so on. Matches inside string literals are refused too, which errs
 * toward refusing.
 */
const LOCAL_META_COMMAND_PATTERN = new RegExp(
  String.raw`\\(?:` +
    [
      // Shell commands: \! runs one, and \o, \g, \gx and \w pipe output to one with `|cmd`.
      '!',
      'o',
      'out',
      'g',
      'gx',
      'w',
      'write',
      // Local files: \copy reads or writes them (or runs a program), as do the large-object
      // commands, \s writes the history and \cd changes directory.
      'copy',
      'lo_import',
      'lo_export',
      's',
      'cd',
      'setenv',
      // Another file, which this check can't see.
      'i',
      'ir',
      'include',
      'include_relative',
      // Another server, which would receive the database password.
      'c',
      'connect',
      // Editors, prompts and loops, which would wait forever.
      'e',
      'edit',
      'ef',
      'ev',
      'prompt',
      'password',
      'watch'
    ].join('|') +
    String.raw`)(?![\w])`,
  'i'
);

/**
 * Refuses a `pg_psql` command that psql would run as a meta-command.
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

/**
 * Refuses a `pg_psql` SQL file that contains a meta-command that could act on the user's machine.
 * The file is read from the same working directory the Heroku CLI uses.
 *
 * @param file - The value passed to `pg:psql --file`.
 * @throws {Error} If the file can't be read, or contains a backtick (which psql expands into a
 *   shell command's output in meta-command arguments) or a refused meta-command.
 */
export async function assertSafeSqlFile(file: string): Promise<void> {
  let contents: string;
  try {
    contents = await readFile(path.resolve(file), 'utf8');
  } catch (error) {
    throw new Error(`pg_psql could not read the SQL file ${file}: ${(error as Error).message}`);
  }

  if (contents.includes('`')) {
    throw new Error(
      `pg_psql does not run SQL files that contain a backtick, because psql runs backtick text as a shell command in meta-command arguments. Remove it from ${file}, or run the file with psql directly.`
    );
  }
  const metaCommand = LOCAL_META_COMMAND_PATTERN.exec(contents);
  if (metaCommand) {
    throw new Error(
      `pg_psql does not run SQL files that use ${metaCommand[0]}, because it can run commands, touch local files, connect elsewhere or wait for input. Remove it from ${file}, or run the file with psql directly.`
    );
  }
}
