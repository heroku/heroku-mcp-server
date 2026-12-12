#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import * as pjson from '../package.json' with { type: 'json' };
import { registerTools } from './register-tools.js';
import * as devCenterResource from './resources/dev-center-resource.js';

import { HerokuREPL } from './repl/heroku-cli-repl.js';
import { isPluginInstalled } from './utils/plugin-detector.js';
import { redactValue } from './utils/redact.js';
import { redactionOptionsFromEnv, serverInstructions, startupNotices } from './utils/scrubbed-tool.js';

const VERSION = pjson.default.version;

const redaction = redactionOptionsFromEnv();
for (const line of startupNotices(redaction)) process.stderr.write(`${line}\n`);

const server = new McpServer(
  { name: 'Heroku MCP Server', version: VERSION },
  {
    capabilities: {
      tools: {
        listChanged: true
      }
    },
    instructions: serverInstructions(redaction)
  }
);
const requestTimeout = isNaN(Number(process.env.MCP_SERVER_REQUEST_TIMEOUT))
  ? 15_000
  : Number(process.env.MCP_SERVER_REQUEST_TIMEOUT);
// Tear down the underlying Heroku CLI REPL process after this many ms of
// inactivity so an idle server does not keep a CLI process spinning
// (W-24704373 / #180). Defaults to 10 minutes; set to 0 to disable idle teardown.
const idleTimeout = isNaN(Number(process.env.MCP_SERVER_IDLE_TIMEOUT))
  ? 600_000
  : Number(process.env.MCP_SERVER_IDLE_TIMEOUT);
const herokuRepl = new HerokuREPL(requestTimeout, idleTimeout);

// Log MCP-formatted fatal errors but do NOT exit. With lazy start + idle
// respawn (W-24704373 / #180) a fatalError can now fire mid-session on a
// transient CLI failure; the REPL settles the in-flight command with the error
// text, so the client gets a tool error and the server stays up to retry on the
// next call. Exiting here would crash the whole server on a single bad respawn.
herokuRepl.on('fatalError', (mcpError) => {
  // The error text can echo CLI output, so it is redacted even when tool-output redaction is off.
  // Each string is redacted before it is serialized: JSON escapes (`\n`, `\"`) would hide a
  // `NAME=value` line or a private key from the patterns.
  process.stderr.write(JSON.stringify(redactValue(mcpError).value) + '\n');
});

// Clean up the Heroku CLI REPL process on shutdown so it is not left running as
// an orphan when the MCP client terminates the server (W-24704373 / #180).
const shutdown = (): void => {
  herokuRepl[Symbol.dispose]();
  process.exit(0);
};
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  process.once(signal, shutdown);
}

// AI tools are only registered if the plugin is installed
const hasAiPlugin = isPluginInstalled('@heroku/plugin-ai');
process.stderr.write(
  hasAiPlugin
    ? '[Plugin Check] @heroku/plugin-ai: INSTALLED - Registering AI tools\n'
    : '[Plugin Check] @heroku/plugin-ai: NOT INSTALLED - Skipping AI tools\n'
);
registerTools(server, herokuRepl, { includeAiTools: hasAiPlugin, redaction });

// Register the Dev Center resource
devCenterResource.registerDevCenterResource(server);

/**
 * Run the server
 */
export const runServer = async (): Promise<void> => {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('Heroku MCP Server running on stdio');
  /**
   * Hook to intercept all command results before they are
   * sent back to the LLM. This is useful for logging
   * or modifying command results (not-implemented).
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  for await (const command of herokuRepl) {
    // do nothing until logger is implemented
  }
};
