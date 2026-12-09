/**
 * Single declaration site for every tool's MCP annotations. It follows the rubric
 * of `@heroku/mcp-core`'s `TOOL_ANNOTATIONS` (the table behind the remote Heroku
 * MCP connector), but the two tool sets are mostly named differently
 * (`ps_scale` here, `scale_formation` there), so there is no shared table to
 * check against. The names they share agree. Each entry declares the tool's
 * `title` and the standard MCP hints. Clients use the hints to decide how to approve a call (e.g. prompting
 * before a `destructiveHint: true` tool). The hints and `CONFIRMATION_COPY` are
 * advisory: the server does not gate calls itself, and a model that has been
 * prompt-injected can ignore the copy.
 *
 * Spec (MCP 2025-06-18 and later) defaults when a hint is omitted:
 *   - readOnlyHint: false
 *   - destructiveHint: true (only meaningful when readOnlyHint is false)
 *   - idempotentHint: false
 *   - openWorldHint: true
 * so a tool that states nothing is treated as a destructive write.
 *
 * Rubric (mcp-core's, plus the "arbitrary code or SQL" clause): `readOnlyHint:
 * true` only when no input can change state. A tool that can mutate state
 * through any input (e.g. `ps_scale` with a `dyno` argument) is not read-only.
 * Where a read is common, split the write into its own tool (`pg_query` and
 * `pg_psql`, `pg_outliers` and `pg_outliers_reset`). `destructiveHint: true`
 * means the tool can delete a resource or data, modify one in a way that can
 * break or interrupt it (overwrite, outage, rename, production change), run
 * arbitrary code or SQL against it, or incur charges. All other mutating tools
 * are `false`.
 *
 * Every entry states both `readOnlyHint` and `destructiveHint`, including
 * `destructiveHint: false` on read-only tools. That is stricter than mcp-core,
 * which lets read-only rows omit it, but Anthropic's Connectors Directory and
 * OpenAI's app directory both want explicit booleans. Every destructive tool's
 * description includes `CONFIRMATION_COPY`.
 *
 * `openWorldHint` is left at its default (`true`): every tool talks to the
 * Heroku platform, an external system, so stating it would add nothing.
 * `idempotentHint` is left at its default (`false`) because few tools are
 * safely repeatable and a wrong `true` would invite blind retries. mcp-core
 * leaves both unset too.
 *
 * Adding a tool means adding one row here and registering it with
 * `...toolMetadata('<name>')`.
 */

/** Sentence every destructive tool's description includes, for clients that ignore the hints. */
export const CONFIRMATION_COPY = 'Confirm with the user before calling.';

type BaseAnnotations = {
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  title: string;
};

/**
 * A read-only tool, or a mutating one that states `destructiveHint` explicitly
 * (the spec default when omitted is destructive, so a mutating tool must say
 * which it is).
 */
export type ToolMetadata =
  | (BaseAnnotations & { destructiveHint: boolean; readOnlyHint: false })
  | (BaseAnnotations & { destructiveHint: false; readOnlyHint: true });

/** Annotations for every tool, keyed by the tool's public name. */
export const TOOL_ANNOTATIONS = {
  // Apps
  list_apps: { title: 'List Heroku apps', readOnlyHint: true, destructiveHint: false },
  get_app_info: { title: 'Get Heroku app info', readOnlyHint: true, destructiveHint: false },
  create_app: { title: 'Create a Heroku app', readOnlyHint: false, destructiveHint: false },
  // Renaming changes the app's default domain and Git remote, which breaks existing references.
  rename_app: { title: 'Rename a Heroku app', readOnlyHint: false, destructiveHint: true },

  // Maintenance mode. Both directions change what production traffic sees: `on` takes the app
  // offline, and `off` can expose an app mid-migration. mcp-core's `update_app`, which toggles
  // maintenance, is destructive for the same reason.
  maintenance_on: { title: 'Turn on maintenance mode', readOnlyHint: false, destructiveHint: true },
  maintenance_off: { title: 'Turn off maintenance mode', readOnlyHint: false, destructiveHint: true },

  // Logs, spaces, teams
  get_app_logs: { title: 'Get recent app logs', readOnlyHint: true, destructiveHint: false },
  list_private_spaces: { title: 'List private spaces', readOnlyHint: true, destructiveHint: false },
  list_teams: { title: 'List teams', readOnlyHint: true, destructiveHint: false },

  // Add-ons
  list_addons: { title: 'List add-ons', readOnlyHint: true, destructiveHint: false },
  get_addon_info: { title: 'Get add-on info', readOnlyHint: true, destructiveHint: false },
  // Provisioning bills the app owner per plan and can restart the app (config vars change).
  create_addon: { title: 'Provision an add-on', readOnlyHint: false, destructiveHint: true },
  list_addon_services: { title: 'List add-on services', readOnlyHint: true, destructiveHint: false },
  list_addon_plans: { title: 'List add-on plans', readOnlyHint: true, destructiveHint: false },

  // Heroku Postgres
  // Runs arbitrary SQL, including DDL and DELETE, and SQL files, so it cannot honestly be read-only.
  pg_psql: { title: 'Run a SQL statement', readOnlyHint: false, destructiveHint: true },
  // One SELECT-like statement in a `BEGIN READ ONLY` transaction; see `toReadOnlyQuery`.
  pg_query: { title: 'Run a read-only SQL query', readOnlyHint: true, destructiveHint: false },
  pg_info: { title: 'Get database info', readOnlyHint: true, destructiveHint: false },
  pg_ps: { title: 'List active queries', readOnlyHint: true, destructiveHint: false },
  pg_locks: { title: 'List database locks', readOnlyHint: true, destructiveHint: false },
  pg_outliers: { title: 'Find slow queries', readOnlyHint: true, destructiveHint: false },
  // Permanently clears pg_stat_statements, the history pg_outliers reports on.
  pg_outliers_reset: { title: 'Reset query statistics', readOnlyHint: false, destructiveHint: true },
  // `pg:credentials` with no subcommand only lists credentials and their state.
  pg_credentials: { title: 'List database credentials', readOnlyHint: true, destructiveHint: false },
  pg_kill: { title: 'Stop a database query', readOnlyHint: false, destructiveHint: true },
  // `data:maintenances` (and `:info`) and `pg:backups` with no subcommand only report status.
  pg_maintenance: { title: 'Get database maintenance info', readOnlyHint: true, destructiveHint: false },
  pg_backups: { title: 'List database backups', readOnlyHint: true, destructiveHint: false },
  // Every action schedules, starts or cancels a version upgrade, or creates a temporary follower.
  pg_upgrade: { title: 'Upgrade PostgreSQL version', readOnlyHint: false, destructiveHint: true },

  // Dynos. `ps_scale` without `dyno` only reports the formation, but with it can scale to zero
  // or change billed dyno sizes.
  ps_list: { title: 'List app dynos', readOnlyHint: true, destructiveHint: false },
  ps_scale: { title: 'Scale dynos', readOnlyHint: false, destructiveHint: true },
  ps_restart: { title: 'Restart dynos', readOnlyHint: false, destructiveHint: true },

  // Pipelines
  pipelines_create: { title: 'Create a pipeline', readOnlyHint: false, destructiveHint: false },
  pipelines_promote: { title: 'Promote a pipeline', readOnlyHint: false, destructiveHint: true },
  pipelines_list: { title: 'List pipelines', readOnlyHint: true, destructiveHint: false },
  pipelines_info: { title: 'Get pipeline info', readOnlyHint: true, destructiveHint: false },

  // Deployment
  // Releases new code to an existing app or creates billed resources from app.json.
  deploy_to_heroku: { title: 'Deploy to Heroku', readOnlyHint: false, destructiveHint: true },
  // Runs arbitrary commands on a billed dyno with the app's config vars and network access.
  deploy_one_off_dyno: { title: 'Run a one-off dyno', readOnlyHint: false, destructiveHint: true },

  // Heroku Managed Inference and Agents (registered only when @heroku/plugin-ai is installed)
  list_ai_available_models: { title: 'List AI models', readOnlyHint: true, destructiveHint: false },
  // Provisions a billed add-on, like create_addon.
  provision_ai_model: { title: 'Provision an AI model', readOnlyHint: false, destructiveHint: true },
  // Billed per request; agent tools can run commands on the app's dynos, and `output` writes a local file.
  make_ai_inference: { title: 'Run an AI inference request', readOnlyHint: false, destructiveHint: true }
} as const satisfies Record<string, ToolMetadata>;

/** Public name of every tool with an annotation entry. */
export type ToolName = keyof typeof TOOL_ANNOTATIONS;

/**
 * The `title` and `annotations` for a tool's `registerTool` config. The title goes in both
 * places: top-level `title` is what current clients display, and `annotations.title` is what
 * clients on older spec revisions read.
 *
 * @param name - The tool's public name
 * @returns The fields to spread into the `registerTool` config
 */
export const toolMetadata = (name: ToolName): { annotations: ToolMetadata; title: string } => ({
  title: TOOL_ANNOTATIONS[name].title,
  annotations: TOOL_ANNOTATIONS[name]
});
