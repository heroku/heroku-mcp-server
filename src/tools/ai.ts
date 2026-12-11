import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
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
 * Register list_ai_available_models tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerListAiAvailableModelsTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'list_ai_available_models',
    {
      ...toolMetadata('list_ai_available_models'),
      description: 'List available AI inference models with their types and supported regions',
      inputSchema: z.object({}).shape
    },
    async (): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.LIST_AI_AVAILABLE_MODELS).build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for provisioning an AI model
 */
export const provisionAiModelOptionsSchema = z.object({
  app: z.string().describe('App to provision the model on and attach it to'),
  modelName: z
    .string()
    .describe(
      'Name of the AI model to provision access for. Valid model names can be found with tool "list_ai_available_models"'
    ),
  as: z
    .string()
    .optional()
    .describe('Alias for the model resource when attaching to the app. Randomly generated if not provided.'),
  confirm: z
    .string()
    .optional()
    .describe(
      'App name. Pass it only after the user has approved overwriting the existing config vars or attachment the CLI warns about (e.g. `as` naming an existing alias replaces it). The CLI asks only in that case; without this the call stalls at its prompt'
    )
});

/**
 * Type for provision AI model options
 */
export type ProvisionAiModelOptions = z.infer<typeof provisionAiModelOptionsSchema>;

/**
 * Register create_app tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerProvisionAiModelTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'provision_ai_model',
    {
      ...toolMetadata('provision_ai_model'),
      description: `Provision a Heroku Managed Inference model add-on on an app (metered billing). Adds config vars to the app. ${CONFIRMATION_COPY}`,
      inputSchema: provisionAiModelOptionsSchema.shape
    },
    async (options: ProvisionAiModelOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PROVISION_AI_MODEL)
        .addPositionalArguments({ modelName: options.modelName })
        .addFlags({
          app: options.app,
          as: options.as,
          confirm: options.confirm
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Schema for agent message
 */
const agentMessageSchema = z.object({
  role: z.string(),
  content: z.string()
});

/**
 * Schema for agent tool parameters
 */
const agentToolParametersSchema = z.object({
  type: z.string(),
  properties: z.record(z.string(), z.unknown()),
  required: z.array(z.string())
});

/**
 * Schema for agent tool params
 */
const agentToolParamsSchema = z.object({
  cmd: z.string().optional(),
  description: z.string().optional(),
  parameters: agentToolParametersSchema.optional()
});

/**
 * Schema for agent runtime params
 */
const agentRuntimeParamsSchema = z.object({
  // eslint-disable-next-line camelcase
  target_app_name: z.string().optional(),
  // eslint-disable-next-line camelcase
  tool_params: agentToolParamsSchema.optional()
});

/**
 * Schema for agent tool
 */
const agentToolSchema = z.object({
  type: z.string(),
  name: z.string(),
  description: z.string().optional(),
  // eslint-disable-next-line camelcase
  runtime_params: agentRuntimeParamsSchema.optional()
});

/**
 * Schema for agent request
 */
const agentRequestSchema = z.object({
  model: z.string(),
  messages: z.array(agentMessageSchema),
  // eslint-disable-next-line camelcase
  max_tokens_per_inference_request: z.number().optional(),
  stop: z.array(z.string()).optional(),
  temperature: z.number().optional(),
  tools: z.array(agentToolSchema).optional(),
  // eslint-disable-next-line camelcase
  top_p: z.number().optional()
});

/**
 * Schema for making an AI inference request
 */
export const aiInferenceOptionsSchema = z.object({
  app: z.string().describe('App name or ID the model resource is attached to (needed to resolve an alias)'),
  modelResource: z.string().describe('Model resource ID or alias (an alias requires app)').default('heroku-inference'),
  opts: agentRequestSchema.describe(
    'Agents API request (messages, tools, etc.). model is ignored: modelResource decides'
  ),
  json: z.boolean().optional().describe('Output all completions as JSON').default(false),
  output: z
    .string()
    .optional()
    .describe(
      'Local file path to write the response to instead of printing it (final message; all completions if json). The file is written by the Heroku CLI and is NOT redacted'
    ),
  revealCredentials: revealCredentialsField
});

/**
 * Type for AI inference options
 */
export type AiInferenceOptions = z.infer<typeof aiInferenceOptionsSchema>;

/**
 * Register make_ai_inference tool
 *
 * @param server MCP server instance
 * @param herokuRepl Heroku REPL instance
 */
export const registerMakeAiInferenceTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'make_ai_inference',
    {
      ...toolMetadata('make_ai_inference'),
      description: `Send an inference request to a provisioned Heroku Managed Inference model (Agents API). Billed per request; agent tools in opts can run commands on the app's dynos. Writes a local file if output is set; that file is not redacted. ${CONFIRMATION_COPY}`,
      inputSchema: aiInferenceOptionsSchema.shape
    },
    async (options: AiInferenceOptions): Promise<McpToolResponse> => {
      // Passing a json string to the opts flag is brittle,
      // so we write the json to a file and pass the file path instead
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'com.heroku.mcp.ai.inference'));
      const optsFilePath = path.join(tempDir, 'opts.json');
      await fs.writeFile(optsFilePath, JSON.stringify(options.opts, null, 0));

      const command = new CommandBuilder(TOOL_COMMAND_MAP.AI_AGENTS_CALL)
        .addPositionalArguments({ modelResource: options.modelResource })
        .addFlags({
          app: options.app,
          json: options.json,
          output: options.output,
          optfile: optsFilePath
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      await fs.rm(tempDir, { recursive: true });
      return handleCliOutput(output);
    }
  );
};
