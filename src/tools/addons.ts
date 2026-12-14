import { z } from 'zod';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { handleCliOutput } from '../utils/handle-cli-output.js';
import { CONFIRMATION_COPY, toolMetadata } from '../utils/tool-annotations.js';
import { CommandBuilder } from '../utils/command-builder.js';
import { TOOL_COMMAND_MAP } from '../utils/tool-commands.js';
import { HerokuREPL } from '../repl/heroku-cli-repl.js';
import { McpToolResponse } from '../utils/mcp-tool-response.js';
import { revealCredentialsField } from '../utils/reveal-credentials.js';

/**
 * Schema for listing Heroku add-ons with filters
 */
export const listAddonsOptionsSchema = z.object({
  all: z.boolean().optional().describe('List add-ons for all accessible apps (no attachments). Overrides app'),
  app: z.string().optional().describe('App whose add-ons and attachments to list. Uses Git remote default if omitted'),
  revealCredentials: revealCredentialsField
});

/**
 * Type definition for the options used when listing Heroku add-ons.
 */
export type ListAddonsOptions = z.infer<typeof listAddonsOptionsSchema>;

/**
 * Registers the list_addons tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerListAddonsTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'list_addons',
    {
      ...toolMetadata('list_addons'),
      description:
        'List the add-ons provisioned for a Heroku app (with attachments), or for all accessible apps. Shows plan, price and state.',
      inputSchema: listAddonsOptionsSchema.shape
    },
    async (options: ListAddonsOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.LIST_ADDONS)
        .addFlags({
          all: options.all,
          app: options.app
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for getting information about a specific Heroku add-on.
 */
export const getAddonInfoOptionsSchema = z.object({
  addon: z.string().describe('Add-on identifier: UUID, name (postgresql-curved-12345), or attachment name (DATABASE)'),
  app: z
    .string()
    .optional()
    .describe('App context for lookup. Required for attachment names (e.g. DATABASE). Uses Git remote default'),
  revealCredentials: revealCredentialsField
});

/**
 * Type definition for the options used when getting add-on information.
 */
export type GetAddonInfoOptions = z.infer<typeof getAddonInfoOptionsSchema>;

/**
 * Registers the get_addon_info tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerGetAddonInfoTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'get_addon_info',
    {
      ...toolMetadata('get_addon_info'),
      description: 'Get add-on details: plan, price, state, owning app, attachments',
      inputSchema: getAddonInfoOptionsSchema.shape
    },
    async (options: GetAddonInfoOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.GET_ADDON_INFO)
        .addFlags({ app: options.app })
        .addPositionalArguments({ addon: options.addon })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for creating a new Heroku add-on.
 */
export const createAddonOptionsSchema = z.object({
  app: z.string().describe('Target app for add-on. Must have write access. Region/space affects availability'),
  as: z
    .string()
    .optional()
    .describe(
      'Name for the initial attachment, used as the config var prefix. If it names an existing attachment (e.g. DATABASE), that attachment is replaced'
    ),
  name: z.string().optional().describe('Global add-on identifier. Must be unique across all Heroku add-ons'),
  serviceAndPlan: z.string().describe('Format: service_slug:plan_slug (e.g., heroku-postgresql:essential-0)'),
  confirm: z
    .string()
    .optional()
    .describe(
      'App name. Pass it only after the user has approved overwriting the existing config vars or attachment the CLI warns about (e.g. `as` naming an existing attachment replaces it). The CLI asks only in that case; without this the call stalls at its prompt'
    )
});

/**
 * Type definition for the options used when creating an add-on.
 */
export type CreateAddonOptions = z.infer<typeof createAddonOptionsSchema>;

/**
 * Registers the create_addon tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerCreateAddonTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'create_addon',
    {
      ...toolMetadata('create_addon'),
      description: `Provision an add-on on an app (billed to the app owner per plan). Adds config vars and restarts the app when provisioning completes; returns before then (check get_addon_info). ${CONFIRMATION_COPY}`,
      inputSchema: createAddonOptionsSchema.shape
    },
    async (options: CreateAddonOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.CREATE_ADDON)
        .addFlags({
          app: options.app,
          as: options.as,
          name: options.name,
          confirm: options.confirm
        })
        .addPositionalArguments({ 'service:plan': options.serviceAndPlan })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for listing available add-on services.
 */
export const listAddonServicesOptionsSchema = z.object({
  json: z.boolean().optional().describe('JSON output with full service records. Default: table')
});

/**
 * Type definition for the options used when listing add-on services.
 */
export type ListAddonServicesOptions = z.infer<typeof listAddonServicesOptionsSchema>;

/**
 * Registers the list_addon_services tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerListAddonServicesTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'list_addon_services',
    {
      ...toolMetadata('list_addon_services'),
      description: 'List available add-on services (slug, name, state)',
      inputSchema: listAddonServicesOptionsSchema.shape
    },
    async (options: ListAddonServicesOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.LIST_ADDON_SERVICES)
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
 * Schema for listing plans for a specific add-on service.
 */
export const listAddonPlansOptionsSchema = z.object({
  service: z.string().describe('Service slug (e.g., heroku-postgresql). Get from list_addon_services'),
  json: z
    .boolean()
    .optional()
    .describe('JSON output with full plan records. Default: table (slug, name, price, max price)')
});

/**
 * Type definition for the options used when listing add-on service plans.
 */
export type ListAddonPlansOptions = z.infer<typeof listAddonPlansOptionsSchema>;

/**
 * Registers the list_addon_plans tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerListAddonPlansTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'list_addon_plans',
    {
      ...toolMetadata('list_addon_plans'),
      description: 'List the plans for an add-on service, cheapest first, with price and default marker',
      inputSchema: listAddonPlansOptionsSchema.shape
    },
    async (options: ListAddonPlansOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.LIST_ADDON_PLANS)
        .addFlags({
          json: options.json
        })
        .addPositionalArguments({ service: options.service })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};
