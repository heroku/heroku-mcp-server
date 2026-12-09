import { z } from 'zod';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { handleCliOutput } from '../utils/handle-cli-output.js';
import { CONFIRMATION_COPY, toolMetadata } from '../utils/tool-annotations.js';
import { CommandBuilder } from '../utils/command-builder.js';
import { TOOL_COMMAND_MAP } from '../utils/tool-commands.js';
import { toReadOnlyQuery } from '../utils/read-only-sql.js';
import { assertNoMetaCommand, assertSafeSqlFile } from '../utils/psql-meta-commands.js';
import type { HerokuREPL } from '../repl/heroku-cli-repl.js';
import type { McpToolResponse } from '../utils/mcp-tool-response.js';

/**
 * Schema for executing PostgreSQL queries.
 */
export const pgPsqlOptionsSchema = z.object({
  command: z
    .string()
    .optional()
    .describe('SQL command. Single line. No psql meta-commands (\\d, \\!). Takes precedence over file'),
  file: z
    .string()
    .optional()
    .describe(
      'Local SQL file path. Used when command is not provided. Refused if it runs shell commands or touches local files'
    ),
  credential: z.string().optional().describe('credential to use'),
  app: z.string().describe('app to run command against'),
  database: z
    .string()
    .optional()
    .describe(
      'Database identifier: config var, name, ID, alias. Format: APP_NAME::DB for other apps. Default: DATABASE_URL'
    )
});

export type PgPsqlOptions = z.infer<typeof pgPsqlOptionsSchema>;

/**
 * Schema for running a read-only SQL query.
 */
export const pgQueryOptionsSchema = z.object({
  command: z
    .string()
    .describe(
      'One read-only SQL statement starting with SELECT, WITH, SHOW, EXPLAIN, TABLE or VALUES. No ";" except at the end'
    ),
  credential: z.string().optional().describe('credential to use'),
  app: z.string().describe('app to run command against'),
  database: z
    .string()
    .optional()
    .describe(
      'Database identifier: config var, name, ID, alias. Format: APP_NAME::DB for other apps. Default: DATABASE_URL'
    )
});

export type PgQueryOptions = z.infer<typeof pgQueryOptionsSchema>;

/**
 * Schema for getting database information.
 */
export const pgInfoOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: all databases')
});

export type PgInfoOptions = z.infer<typeof pgInfoOptionsSchema>;

/**
 * Schema for viewing active queries.
 */
export const pgPsOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  verbose: z.boolean().optional().describe('Show query plan and memory usage'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgPsOptions = z.infer<typeof pgPsOptionsSchema>;

/**
 * Schema for viewing database locks.
 */
export const pgLocksOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  truncate: z.boolean().optional().describe('Truncate queries to 40 chars'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgLocksOptions = z.infer<typeof pgLocksOptionsSchema>;

/**
 * Schema for viewing query statistics.
 */
export const pgOutliersOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  num: z.number().optional().describe('Number of queries to show. Default: 10'),
  truncate: z.boolean().optional().describe('Truncate queries to 40 chars'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgOutliersOptions = z.infer<typeof pgOutliersOptionsSchema>;

/**
 * Schema for resetting query statistics.
 */
export const pgOutliersResetOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgOutliersResetOptions = z.infer<typeof pgOutliersResetOptionsSchema>;

/**
 * Schema for viewing database credentials.
 */
export const pgCredentialsOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgCredentialsOptions = z.infer<typeof pgCredentialsOptionsSchema>;

/**
 * Schema for terminating database processes.
 */
export const pgKillOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  pid: z.number().describe('Process ID to terminate'),
  force: z.boolean().optional().describe('Force immediate termination'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgKillOptions = z.infer<typeof pgKillOptionsSchema>;

/**
 * Schema for viewing database maintenance.
 */
export const pgMaintenanceOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  database: z
    .string()
    .optional()
    .describe(
      'Database add-on, attachment or config var, e.g. DATABASE. Shows its most recent maintenance. Default: list maintenances for all data add-ons'
    )
});

export type PgMaintenanceOptions = z.infer<typeof pgMaintenanceOptionsSchema>;

/**
 * Schema for managing database backups.
 */
export const pgBackupsOptionsSchema = z.object({
  app: z.string().describe('Target app name')
});

export type PgBackupsOptions = z.infer<typeof pgBackupsOptionsSchema>;

/**
 * Schema for upgrading database version.
 */
export const pgUpgradeOptionsSchema = z.object({
  app: z.string().describe('Target app name'),
  action: z
    .enum(['prepare', 'run', 'dryrun', 'cancel'])
    .describe(
      'prepare: schedule the upgrade of a Standard-tier or higher leader database for its next maintenance window. ' +
        'run: upgrade an Essential-tier database or a follower now (a follower stops following and becomes writable), ' +
        'or start a prepared upgrade on a leader. ' +
        'dryrun: test the upgrade on a temporary follower of a leader database; Heroku emails the results. ' +
        'cancel: cancel a scheduled upgrade that has not started'
    ),
  version: z.string().optional().describe('PostgreSQL version target. Default: latest supported. Not used by cancel'),
  confirm: z
    .string()
    .describe('The app name, confirming the user approved this action. The CLI rejects any other value'),
  database: z
    .string()
    .optional()
    .describe('Database identifier. Format: APP_NAME::DB for other apps. Default: DATABASE_URL')
});

export type PgUpgradeOptions = z.infer<typeof pgUpgradeOptionsSchema>;

const PG_UPGRADE_COMMANDS = {
  prepare: TOOL_COMMAND_MAP.PG_UPGRADE_PREPARE,
  run: TOOL_COMMAND_MAP.PG_UPGRADE_RUN,
  dryrun: TOOL_COMMAND_MAP.PG_UPGRADE_DRYRUN,
  cancel: TOOL_COMMAND_MAP.PG_UPGRADE_CANCEL
} as const satisfies Record<PgUpgradeOptions['action'], string>;

/**
 * Registers the pg:psql tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgPsqlTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_psql',
    {
      ...toolMetadata('pg_psql'),
      description:
        'Run SQL that can change data or schema: INSERT, UPDATE, DELETE, DDL, multiple statements, or a SQL file. For read-only queries, use pg_query. Confirm with the user before calling.',
      inputSchema: pgPsqlOptionsSchema.shape
    },
    async (options: PgPsqlOptions): Promise<McpToolResponse> => {
      // With neither, `pg:psql` opens an interactive session that never returns.
      if (!options.command?.trim() && !options.file?.trim()) {
        throw new Error('pg_psql needs either command or file.');
      }
      if (options.command) {
        assertNoMetaCommand(options.command);
      }
      if (options.file) {
        await assertSafeSqlFile(options.file);
      }
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_PSQL)
        .addFlags({
          app: options.app,
          command: options.command?.replaceAll('\n', ' '),
          file: options.file,
          credential: options.credential
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg_query tool, the read-only counterpart to pg_psql. See `toReadOnlyQuery` for
 * how the query is kept read-only.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgQueryTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_query',
    {
      ...toolMetadata('pg_query'),
      description:
        'Run one read-only SQL query (SELECT, WITH, SHOW, EXPLAIN, TABLE, VALUES) in a read-only transaction: inspect data, schema and query plans. Use pg_psql to change data or schema',
      inputSchema: pgQueryOptionsSchema.shape
    },
    async (options: PgQueryOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_PSQL)
        .addFlags({
          app: options.app,
          command: toReadOnlyQuery(options.command.replaceAll('\n', ' ')),
          credential: options.credential
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:info tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgInfoTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_info',
    {
      ...toolMetadata('pg_info'),
      description: 'View database status: config, metrics, resources, health',
      inputSchema: pgInfoOptionsSchema.shape
    },
    async (options: PgInfoOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_INFO)
        .addFlags({
          app: options.app
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:ps tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgPsTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_ps',
    {
      ...toolMetadata('pg_ps'),
      description: 'Monitor active queries: progress, resources, performance',
      inputSchema: pgPsOptionsSchema.shape
    },
    async (options: PgPsOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_PS)
        .addFlags({
          app: options.app,
          verbose: options.verbose
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:locks tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgLocksTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_locks',
    {
      ...toolMetadata('pg_locks'),
      description: 'Analyze locks: blocked queries, deadlocks, concurrency',
      inputSchema: pgLocksOptionsSchema.shape
    },
    async (options: PgLocksOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_LOCKS)
        .addFlags({
          app: options.app,
          truncate: options.truncate
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:outliers tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgOutliersTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_outliers',
    {
      ...toolMetadata('pg_outliers'),
      description:
        'Find resource-heavy queries: performance, patterns, optimization. To clear the statistics, use pg_outliers_reset',
      inputSchema: pgOutliersOptionsSchema.shape
    },
    async (options: PgOutliersOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_OUTLIERS)
        .addFlags({
          app: options.app,
          num: options.num?.toString(),
          truncate: options.truncate
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg_outliers_reset tool, split from pg_outliers so that finding slow queries is
 * read-only.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgOutliersResetTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_outliers_reset',
    {
      ...toolMetadata('pg_outliers_reset'),
      description:
        'Reset the query statistics (pg_stat_statements) that pg_outliers reports on. The collected history is permanently deleted. Confirm with the user before calling.',
      inputSchema: pgOutliersResetOptionsSchema.shape
    },
    async (options: PgOutliersResetOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_OUTLIERS)
        .addFlags({
          app: options.app,
          reset: true
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:credentials tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgCredentialsTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_credentials',
    {
      ...toolMetadata('pg_credentials'),
      description: 'List database credentials and their state. Does not show passwords or connection URLs',
      inputSchema: pgCredentialsOptionsSchema.shape
    },
    async (options: PgCredentialsOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_CREDENTIALS)
        .addFlags({
          app: options.app
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:kill tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgKillTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_kill',
    {
      ...toolMetadata('pg_kill'),
      description: `Stop processes: stuck queries, blocking transactions, runaway operations. ${CONFIRMATION_COPY}`,
      inputSchema: pgKillOptionsSchema.shape
    },
    async (options: PgKillOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_KILL)
        .addFlags({
          app: options.app,
          force: options.force
        })
        .addPositionalArguments({
          pid: options.pid.toString(),
          database: options.database
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg_maintenance tool with the MCP server. The CLI removed `pg:maintenance`; this uses
 * `data:maintenances` to list maintenances for every data add-on on the app, or
 * `data:maintenances:info` for one database.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgMaintenanceTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_maintenance',
    {
      ...toolMetadata('pg_maintenance'),
      description: 'View data add-on maintenance: windows, schedules, status, required-by dates',
      inputSchema: pgMaintenanceOptionsSchema.shape
    },
    async (options: PgMaintenanceOptions): Promise<McpToolResponse> => {
      const command = options.database
        ? new CommandBuilder(TOOL_COMMAND_MAP.DATA_MAINTENANCE_INFO)
            .addFlags({ app: options.app })
            .addPositionalArguments({ database: options.database })
            .build()
        : new CommandBuilder(TOOL_COMMAND_MAP.DATA_MAINTENANCES).addFlags({ app: options.app }).build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg:backups tool with the MCP server.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgBackupsTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_backups',
    {
      ...toolMetadata('pg_backups'),
      description: 'List database backups, restores and backup schedules',
      inputSchema: pgBackupsOptionsSchema.shape
    },
    async (options: PgBackupsOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(TOOL_COMMAND_MAP.PG_BACKUPS)
        .addFlags({
          app: options.app
        })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};

/**
 * Registers the pg_upgrade tool with the MCP server. `pg:upgrade` is a topic, not a command, so
 * `action` picks the subcommand. Each one prompts for the app name unless `--confirm` is passed,
 * so `confirm` is required to keep the CLI from waiting for input.
 *
 * @param server - The MCP server instance to register the tool with
 * @param herokuRepl - The Heroku REPL instance for executing commands
 */
export const registerPgUpgradeTool = (server: McpServer, herokuRepl: HerokuREPL): void => {
  server.registerTool(
    'pg_upgrade',
    {
      ...toolMetadata('pg_upgrade'),
      description:
        'Upgrade the PostgreSQL version: schedule (prepare), test (dryrun), start (run) or cancel an upgrade. An upgrade cannot be undone. Confirm with the user before calling.',
      inputSchema: pgUpgradeOptionsSchema.shape
    },
    async (options: PgUpgradeOptions): Promise<McpToolResponse> => {
      const command = new CommandBuilder(PG_UPGRADE_COMMANDS[options.action])
        .addFlags({
          app: options.app,
          // `pg:upgrade:cancel` has no --version flag and would reject it.
          version: options.action === 'cancel' ? undefined : options.version,
          confirm: options.confirm
        })
        .addPositionalArguments({ database: options.database })
        .build();

      const output = await herokuRepl.executeCommand(command);
      return handleCliOutput(output);
    }
  );
};
