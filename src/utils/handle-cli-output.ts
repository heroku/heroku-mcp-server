import { McpToolResponse } from './mcp-tool-response.js';

const STARTUP_ERROR_PATTERN = /<<<ERROR>>>\s*Startup error:/;
const STARTUP_ERROR_MESSAGE =
  '[Heroku MCP Server Error] The Heroku CLI could not be started, so Heroku tools cannot run until this is ' +
  'fixed. Do not retry the command. Tell the user what went wrong and pass on the steps in the details below, ' +
  'such as installing or upgrading the Heroku CLI. ';

/**
 * Handles Heroku REPL command output and formats it into a standardized MCP tool response.
 * This function processes both successful command output and error messages.
 *
 * When the output contains error markers (<<<ERROR>>>...<<<END ERROR>>>), it formats
 * the error message with a standardized prefix and returns an error response.
 * Errors whose details start with "Startup error:" mean the Heroku CLI could not be started.
 * They get their own prefix, which tells the model to relay the details (often install or
 * upgrade steps) to the user rather than ignore them.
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
