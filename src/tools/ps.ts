import { z } from 'zod';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { handleCliOutput } from '../utils/handle-cli-output.js';
import { CONFIRMATION_COPY, toolMetadata } from '../utils/tool-annotations.js';
import { CommandBuilder } from '../utils/command-builder.js';
import { TOOL_COMMAND_MAP } from '../utils/tool-commands.js';
import type { HerokuREPL } from '../repl/heroku-cli-repl.js';
import type { McpToolResponse } from '../utils/mcp-tool-response.js';

/**
 * Schema for listing processes.
 */
export const psListOptionsSchema = z.object({
  app: z.string().describe('App name to list processes for'),
  json: z.boolean().optional().describe('Output process info in JSON format')
});

export type PsListOptions = z.infer<typeof psListOptionsSchema>;

/**
 * Schema for scaling processes.
 */
export const psScaleOptionsSchema = z.object({
  app: z.string().describe('App name to scale'),
  dyno: z
    .string()
    .optional()
    .describe('Dyno type and quantity (e.g., web=3:Standard-2X, worker+1). Omit to show current formation')
});

export type PsScaleOptions = z.infer<typeof psScaleOptionsSchema>;

/**
 * Schema for restarting processes.
 */
export const psRestartOptionsSchema = z.object({
  app: z.string().describe('App name to restart processes for'),
  'dyno-name': z
    .string()
    .optional()
    .describe('Specific dyno to restart (e.g., web.1). Excludes process-type. Omit both to restart all'),
  'process-type': z
    .string()
    .optional()
    .describe('Dyno type to restart (e.g., web). Excludes dyno-name. Omit both to restart all')
});

export type PsRestartOptions = z.infer<typeof psRestartOptionsSchema>;

/**
 * Registers the ps tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPsListTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'ps_list',
    {
      ...toolMetadata('ps_list'),
      description:
        "List an app's dynos grouped by process type, with size, command, state and age (including one-off dynos).",
      inputSchema: psListOptionsSchema.shape
    },
    async (options: PsListOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PS)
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
 * Registers the ps:scale tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPsScaleTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'ps_scale',
    {
      ...toolMetadata('ps_scale'),
      description:
        `Scale dyno quantity and/or size per process type. Scaling web to 0 takes the app offline; larger sizes cost more. Omit dyno to just show the current formation (to view running dynos, use ps_list). ${CONFIRMATION_COPY}`,
      inputSchema: psScaleOptionsSchema.shape
    },
    async (options: PsScaleOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PS_SCALE)
        .addFlags({
          app: options.app
        })
        .addPositionalArguments(options.dyno ? { dyno: options.dyno } : {})
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the ps:restart tool with the MCP server.
 *
 * @param server - The MCP server instance.
 * @param herokuRepl - The Heroku REPL instance.
 */
export const registerPsRestartTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'ps_restart',
    {
      ...toolMetadata('ps_restart'),
      description:
        `Restart a specific dyno, a process type, or all dynos on an app. Briefly interrupts the affected dynos. ${CONFIRMATION_COPY}`,
      inputSchema: psRestartOptionsSchema.shape
    },
    async (options: PsRestartOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PS_RESTART)
        .addFlags({
          app: options.app,
          'dyno-name': options['dyno-name'],
          'process-type': options['process-type']
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};
