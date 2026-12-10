import { z } from 'zod';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { handleCliOutput } from '../utils/handle-cli-output.js';
import { toolMetadata } from '../utils/tool-annotations.js';
import { CommandBuilder } from '../utils/command-builder.js';
import { TOOL_COMMAND_MAP } from '../utils/tool-commands.js';
import { HerokuREPL } from '../repl/heroku-cli-repl.js';
import { McpToolResponse } from '../utils/mcp-tool-response.js';

/**
 * Options for the list_private_spaces tool, which runs `heroku spaces`.
 */
export const listPrivateSpacesOptionsSchema = z.object({
  json: z.boolean().optional().describe('JSON output for detailed space metadata, text output if false/omitted')
});

/**
 * Options for the list_private_spaces tool, derived from listPrivateSpacesOptionsSchema.
 */
export type ListPrivateSpacesOptions = z.infer<typeof listPrivateSpacesOptionsSchema>;

/**
 * Registers the list_private_spaces tool, which lists the Heroku Private Spaces the user can access
 * with their name, team, region, state, generation and creation date. With `json`, it returns the
 * full metadata for each space.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerListPrivateSpacesTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'list_private_spaces',
    {
      ...toolMetadata('list_private_spaces'),
      description:
        'List the Heroku Private Spaces you can access (name, team, region, state, generation, created date). JSON output has full space metadata.',
      inputSchema: listPrivateSpacesOptionsSchema.shape
    },
    async (options: ListPrivateSpacesOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.LIST_PRIVATE_SPACES).addFlags({ json: options.json }).build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};
