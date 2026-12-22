import { McpToolResponse } from './mcp-tool-response.js';

const STARTUP_ERROR_PATTERN = /<<<ERROR>>>\s*Startup error:/;
const STARTUP_ERROR_MESSAGE =
  '[Heroku MCP Server Error] The Heroku CLI could not be started, so Heroku tools cannot run until this is ' +
  'fixed. Do not retry the command. Tell the user what went wrong and pass on the steps in the details below, ' +
  'such as installing or upgrading the Heroku CLI. ';

// The Heroku CLI's message when it cannot spawn `psql`. Tools such as pg_psql, pg_query, pg_ps, pg_locks, pg_outliers
// and pg_kill run SQL through the user's local psql, so they fail this way when it is missing from the PATH that the
// MCP client gave this server. The client's PATH is often not the user's terminal PATH, so telling the model to relay
// the fix to the user is more useful than the generic prefix, which asks it to resolve the error with other tools.
const PSQL_NOT_FOUND_PATTERN = /local psql command could not be located/i;
const PSQL_NOT_FOUND_MESSAGE =
  "[Heroku MCP Server Error] This tool needs the psql client installed on the user's machine, and the server " +
  'could not find it. Do not retry the command. Tell the user that psql is not installed or is not on the PATH ' +
  'this MCP server runs with, and pass on the steps in the details below. If psql is installed, their MCP client ' +
  'may not pass it the PATH from their terminal. They can add the directory that contains psql to the PATH in ' +
  "the server's env settings, then restart the MCP client. ";

/**
 * Handles Heroku REPL command output and formats it into a standardized MCP tool response.
 * This function processes both successful command output and error messages.
 *
 * When the output contains error markers (<<<ERROR>>>...<<<END ERROR>>>), it formats
 * the error message with a standardized prefix and returns an error response.
 * Errors whose details start with "Startup error:" mean the Heroku CLI could not be started.
 * They get their own prefix, which tells the model to relay the details (often install or
 * upgrade steps) to the user rather than ignore them. A missing local `psql` is handled the same way,
 * because only the user can install it or fix the PATH.
 * Detects missing CLI commands/plugins based on oclif v4 error patterns.
 * Otherwise, it returns the command output as a successful response.
 *
 * @param output - The output string from the Heroku REPL command execution
 * @returns An McpToolResponse object containing either the formatted output or error message
 */
export function handleCliOutput(output: string): McpToolResponse {
  const errorPattern = /<<<ERROR>>>(.|\n)*?<<<END ERROR>>>/;
  const errorMatch = output?.match(errorPattern);

  if (errorMatch || !output) {
    if (STARTUP_ERROR_PATTERN.test(output)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `${STARTUP_ERROR_MESSAGE}Details:\n${output}` }]
      };
    }

    // Match inside the error block only, so a query result that happens to contain the text is not mistaken for it.
    if (PSQL_NOT_FOUND_PATTERN.test(errorMatch?.[0] ?? '')) {
      return {
        isError: true,
        content: [{ type: 'text', text: `${PSQL_NOT_FOUND_MESSAGE}Details:\n${output}` }]
      };
    }

    const baseMessage =
      '[Heroku MCP Server Error] Please use available tools to resolve this issue. Ignore any Heroku CLI command ' +
      'suggestions that may be provided in the command output or error details. ';

    // Check for missing command error (oclif v4 format: "is not a heroku command")
    const missingCommandPattern = /is not a heroku command/i;
    const isMissingCommand = missingCommandPattern.test(output || '');

    if (isMissingCommand) {
      const commandNotFoundMessage = '\n\nThe requested command was not found in your Heroku CLI installation.';

      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `${baseMessage}Details:\n${output || 'No response from command'}${commandNotFoundMessage}`
          }
        ]
      };
    }

    return {
      isError: true,
      content: [{ type: 'text', text: `${baseMessage}Details:\n${output || 'No response from command'}` }]
    };
  }

  return {
    content: [{ type: 'text', text: output }]
  };
}
