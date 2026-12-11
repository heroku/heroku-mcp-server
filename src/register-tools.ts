import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { HerokuREPL } from './repl/heroku-cli-repl.js';
import * as apps from './tools/apps.js';
import * as spaces from './tools/spaces.js';
import * as teams from './tools/teams.js';
import * as addons from './tools/addons.js';
import * as data from './tools/data.js';
import * as maintenance from './tools/maintenance.js';
import * as ps from './tools/ps.js';
import * as pipelines from './tools/pipelines.js';
import * as deployToHeroku from './tools/deploy-to-heroku.js';
import * as logs from './tools/logs.js';
import * as ai from './tools/ai.js';
import { type RedactionOptions, redactionOptionsFromEnv, withCredentialRedaction } from './utils/scrubbed-tool.js';

/**
 * Registers every tool the server exposes. Kept apart from `index.ts` so tests can register the
 * exact production tool set on an in-memory server.
 *
 * @param server - The MCP server instance to register the tools with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 * @param options - Registration options
 * @param options.includeAiTools - Register the AI tools, which need `@heroku/plugin-ai`
 * @param options.redaction - Credential redaction settings; defaults to the environment
 */
export const registerTools = (
  rawServer: McpServer,
  herokuRepl: HerokuREPL,
  { includeAiTools, redaction = redactionOptionsFromEnv() }: { includeAiTools: boolean; redaction?: RedactionOptions }
): void => {
  // Every tool registers through this server, so none can return output that skipped redaction.
  const server = withCredentialRedaction(rawServer, redaction);

  // App-related tools
  apps.registerListAppsTool(server, herokuRepl);
  apps.registerGetAppInfoTool(server, herokuRepl);
  apps.registerCreateAppTool(server, herokuRepl);
  apps.registerRenameAppTool(server, herokuRepl);

  // Maintenance mode tools
  maintenance.registerMaintenanceOnTool(server, herokuRepl);
  maintenance.registerMaintenanceOffTool(server, herokuRepl);

  // Logs tools
  logs.registerGetAppLogsTool(server, herokuRepl);

  // Space-related tools
  spaces.registerListPrivateSpacesTool(server, herokuRepl);

  // Team-related tools
  teams.registerListTeamsTool(server, herokuRepl);

  // Add-on related tools
  addons.registerListAddonsTool(server, herokuRepl);
  addons.registerGetAddonInfoTool(server, herokuRepl);
  addons.registerCreateAddonTool(server, herokuRepl);
  addons.registerListAddonServicesTool(server, herokuRepl);
  addons.registerListAddonPlansTool(server, herokuRepl);

  // PostgreSQL-related tools
  data.registerPgPsqlTool(server, herokuRepl);
  data.registerPgQueryTool(server, herokuRepl);
  data.registerPgInfoTool(server, herokuRepl);
  data.registerPgPsTool(server, herokuRepl);
  data.registerPgLocksTool(server, herokuRepl);
  data.registerPgOutliersTool(server, herokuRepl);
  data.registerPgOutliersResetTool(server, herokuRepl);
  data.registerPgCredentialsTool(server, herokuRepl);
  data.registerPgKillTool(server, herokuRepl);
  data.registerPgMaintenanceTool(server, herokuRepl);
  data.registerPgBackupsTool(server, herokuRepl);
  data.registerPgUpgradeTool(server, herokuRepl);

  // Process-related tools
  ps.registerPsListTool(server, herokuRepl);
  ps.registerPsScaleTool(server, herokuRepl);
  ps.registerPsRestartTool(server, herokuRepl);

  // Pipelines-related tools
  pipelines.registerPipelinesCreateTool(server, herokuRepl);
  pipelines.registerPipelinesPromoteTool(server, herokuRepl);
  pipelines.registerPipelinesListTool(server, herokuRepl);
  pipelines.registerPipelinesInfoTool(server, herokuRepl);

  // Deploy-to-Heroku tool
  deployToHeroku.registerDeployToHerokuTool(server);
  deployToHeroku.registerDeployOneOffDynoTool(server);

  if (includeAiTools) {
    ai.registerListAiAvailableModelsTool(server, herokuRepl);
    ai.registerProvisionAiModelTool(server, herokuRepl);
    ai.registerMakeAiInferenceTool(server, herokuRepl);
  }
};
