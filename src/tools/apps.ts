import { z } from 'zod';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { handleCliOutput } from '../utils/handle-cli-output.js';
import { CONFIRMATION_COPY, toolMetadata } from '../utils/tool-annotations.js';
import { CommandBuilder } from '../utils/command-builder.js';
import { TOOL_COMMAND_MAP } from '../utils/tool-commands.js';
import { HerokuREPL } from '../repl/heroku-cli-repl.js';
import { McpToolResponse } from '../utils/mcp-tool-response.js';

/**
 * Schema for listing Heroku apps with filters
 */
export const listAppsOptionsSchema = z.object({
  all: z
    .boolean()
    .optional()
    .describe("Include apps in all teams. Default: personal apps, or the default team's if one is set"),
  personal: z.boolean().optional().describe('List personal account apps only, ignoring default team'),
  space: z.string().optional().describe('Filter by private space name. Overrides team'),
  team: z.string().optional().describe('Filter by team name. Ignored if space or personal is set')
});

/**
 * Type for list apps options
 */
export type ListAppsOptions = z.infer<typeof listAppsOptionsSchema>;

/**
 * Register list_apps tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerListAppsTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'list_apps',
    {
      ...toolMetadata('list_apps'),
      description: 'List Heroku apps you own or collaborate on, optionally for a team or private space',
      inputSchema: listAppsOptionsSchema.shape
    },
    async (options: ListAppsOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.LIST_APPS)
        .addFlags({
          all: options.all,
          personal: options.personal,
          space: options.space,
          team: options.team
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for app info retrieval
 */
export const getAppInfoOptionsSchema = z.object({
  app: z.string().describe('Target app name. Requires access permissions'),
  json: z.boolean().optional().describe('JSON output (app, add-ons, dynos, collaborators, pipeline). Default: text')
});

/**
 * Type for app info options
 */
export type GetAppInfoOptions = z.infer<typeof getAppInfoOptionsSchema>;

/**
 * Register get_app_info tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerGetAppInfoTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'get_app_info',
    {
      ...toolMetadata('get_app_info'),
      description: 'Get app details: owner, region, stack, URLs, dyno counts, add-ons, collaborators, pipeline, space',
      inputSchema: getAppInfoOptionsSchema.shape
    },
    async (options: GetAppInfoOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.GET_APP_INFO)
        .addFlags({
          app: options.app,
          json: options.json
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for app creation
 */
export const createAppOptionsSchema = z.object({
  app: z.string().optional().describe('App name. Auto-generated if omitted'),
  region: z.enum(['us', 'eu']).optional().describe('Region: us/eu. Default: us. Excludes space param'),
  space: z.string().optional().describe('Private space name. Inherits region. Excludes region param'),
  team: z.string().optional().describe('Team name for ownership')
});

/**
 * Type for app creation options
 */
export type CreateAppOptions = z.infer<typeof createAppOptionsSchema>;

/**
 * Register create_app tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerCreateAppTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'create_app',
    {
      ...toolMetadata('create_app'),
      description: 'Create app: custom name, region (US/EU), team, private space',
      inputSchema: createAppOptionsSchema.shape
    },
    async (options: CreateAppOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.CREATE_APP)
        .addPositionalArguments({ app: options.app })
        .addFlags({
          region: options.region,
          space: options.space,
          team: options.team
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for app rename
 */
export const renameAppOptionsSchema = z.object({
  app: z.string().describe('Current app name. Requires access'),
  newName: z.string().describe('New unique app name')
});

/**
 * Type for app rename options
 */
export type RenameAppOptions = z.infer<typeof renameAppOptionsSchema>;

/**
 * Register rename_app tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerRenameAppTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'rename_app',
    {
      ...toolMetadata('rename_app'),
      description:
        `Rename a Heroku app. Its default domain and Git URL change, so existing references break (matching local Git remotes are updated). ${CONFIRMATION_COPY}`,
      inputSchema: renameAppOptionsSchema.shape
    },
    async (options: RenameAppOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.RENAME_APP)
        .addFlags({ app: options.app })
        .addPositionalArguments({ newName: options.newName })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};
