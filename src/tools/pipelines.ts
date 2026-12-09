import { z } from 'zod';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { handleCliOutput } from '../utils/handle-cli-output.js';
import { CONFIRMATION_COPY, toolMetadata } from '../utils/tool-annotations.js';
import { CommandBuilder } from '../utils/command-builder.js';
import { TOOL_COMMAND_MAP } from '../utils/tool-commands.js';
import type { HerokuREPL } from '../repl/heroku-cli-repl.js';
import type { McpToolResponse } from '../utils/mcp-tool-response.js';

/**
 * Schema for creating a new pipeline.
 */
export const pipelinesCreateOptionsSchema = z.object({
  name: z.string().describe('Pipeline name'),
  stage: z.enum(['development', 'staging', 'production']).describe('Stage of the app in the pipeline'),
  app: z.string().optional().describe('Existing app to add as the first app in the pipeline. The CLI requires it'),
  team: z
    .string()
    .optional()
    .describe('Team that will own the pipeline. Default: you (or the default team if one is set)')
});

export type PipelinesCreateOptions = z.infer<typeof pipelinesCreateOptionsSchema>;

/**
 * Schema for promoting apps through a pipeline.
 */
export const pipelinesPromoteOptionsSchema = z.object({
  app: z.string().describe('Source app for promotion'),
  to: z
    .string()
    .optional()
    .describe('Target app names, comma-separated (any apps in the pipeline). Default: all apps in the next stage')
});

export type PipelinesPromoteOptions = z.infer<typeof pipelinesPromoteOptionsSchema>;

/**
 * Schema for listing pipelines.
 */
export const pipelinesListOptionsSchema = z.object({
  json: z.boolean().optional().describe('JSON output with full pipeline details. Default: names only')
});

export type PipelinesListOptions = z.infer<typeof pipelinesListOptionsSchema>;

/**
 * Schema for getting pipeline information.
 */
export const pipelinesInfoOptionsSchema = z.object({
  pipeline: z.string().describe('Target pipeline name'),
  json: z.boolean().optional().describe('Enable JSON output')
});

export type PipelinesInfoOptions = z.infer<typeof pipelinesInfoOptionsSchema>;

/**
 * Registers the pipelines:create tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPipelinesCreateTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pipelines_create',
    {
      ...toolMetadata('pipelines_create'),
      description:
        'Create a Heroku pipeline, owned by you or a team, with an existing app as its first app at the given stage',
      inputSchema: pipelinesCreateOptionsSchema.shape
    },
    async (options: PipelinesCreateOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PIPELINES_CREATE)
        .addFlags({
          stage: options.stage,
          app: options.app,
          team: options.team
        })
        .addPositionalArguments({ name: options.name })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pipelines:promote tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPipelinesPromoteTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pipelines_promote',
    {
      ...toolMetadata('pipelines_promote'),
      description:
        `Promote the source app's current release to downstream apps in its pipeline (default: all apps in the next stage). Waits for the promotion to finish and reports each target as succeeded or failed. Targets may include production. ${CONFIRMATION_COPY}`,
      inputSchema: pipelinesPromoteOptionsSchema.shape
    },
    async (options: PipelinesPromoteOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PIPELINES_PROMOTE)
        .addFlags({
          app: options.app,
          to: options.to
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pipelines:list tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPipelinesListTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pipelines_list',
    {
      ...toolMetadata('pipelines_list'),
      description: 'List the Heroku pipelines you can access (names only; use json for details)',
      inputSchema: pipelinesListOptionsSchema.shape
    },
    async (options: PipelinesListOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PIPELINES)
        .addFlags({
          json: options.json
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pipelines:info tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPipelinesInfoTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pipelines_info',
    {
      ...toolMetadata('pipelines_info'),
      description: 'Show a pipeline and its apps by stage',
      inputSchema: pipelinesInfoOptionsSchema.shape
    },
    async (options: PipelinesInfoOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PIPELINES_INFO)
        .addFlags({
          json: options.json
        })
        .addPositionalArguments({ pipeline: options.pipeline })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};
