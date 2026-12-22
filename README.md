# heroku-mcp-server

[![Install MCP Server](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=heroku&config=eyJjb21tYW5kIjoibnB4IC15IEBoZXJva3UvbWNwLXNlcnZlciIsImVudiI6eyJIRVJPS1VfQVBJX0tFWSI6IjxZT1VSX0hFUk9LVV9BVVRIX1RPS0VOPiJ9fQ%3D%3D)

> The Heroku Platform MCP Server works on Common Runtime, Cedar Private and Shield Spaces, and Fir Private Spaces.

## Prerequisites

- **Heroku CLI** must be installed globally on your system, version **10.8.1 or higher**.
  - [Install or upgrade the Heroku CLI](https://devcenter.heroku.com/articles/heroku-cli)
- **`psql`** (the PostgreSQL client) is needed only by the tools that run SQL on your machine: `pg_psql`, `pg_query`,
  `pg_ps`, `pg_locks`, `pg_outliers`, `pg_outliers_reset` and `pg_kill`. Tools that call the Heroku API instead, such as
  `pg_info`, `pg_credentials`, `pg_backups` and `pg_upgrade`, don't use it.
  - [Install `psql`](https://devcenter.heroku.com/articles/heroku-postgresql#local-setup)
  - The server finds `psql` using the `PATH` your MCP client starts it with, which can differ from your terminal's. If
    these tools report that `psql` could not be located even though it works in your terminal, add the directory that
    contains it to `PATH` in the server's `env` setting in your client's configuration, then restart the client.

## Deploy on Heroku

[![Deploy](https://www.herokucdn.com/deploy/button.svg)](https://www.heroku.com/deploy?template=https://github.com/heroku/heroku-mcp-server)

## Overview

The Heroku Platform MCP Server is a specialized Model Context Protocol (MCP) implementation designed to facilitate
seamless interaction between large language models (LLMs) and the Heroku Platform. This server provides a robust set of
tools and capabilities that enable LLMs to read, manage, and operate Heroku Platform resources.

Key Features:

- Direct interaction with Heroku Platform resources through LLM-driven tools
- Secure and authenticated access to Heroku Platform APIs, leveraging the Heroku CLI
- Natural language interface for Heroku Platform interactions

Note: The Heroku Platform MCP Server is currently in early development. As we continue to enhance and refine the
implementation, the available functionality and tools may evolve. We welcome feedback and contributions to help shape
the future of this project.

> **Note:** The [Heroku Platform MCP Server](https://devcenter.heroku.com/articles/heroku-mcp-server) requires the
> Heroku CLI to be installed globally (v10.8.1+). Ensure you have the correct version by running `heroku --version`.

## Configure the Heroku Platform MCP Server

You can configure Claude Desktop, Zed, Cursor, Windsurf, and other clients to work with the Heroku Platform MCP Server.

### Configure the Heroku Platform MCP Server with `heroku mcp:start`

Use `heroku mcp:start` to launch the Heroku Platform MCP Server. We recommend this method as it leverages your existing
Heroku CLI authentication, so you don't need to set the
[`HEROKU_API_KEY`](https://devcenter.heroku.com/articles/heroku-mcp-server#authentication) environment variable. The
`heroku mcp:start` command is available in Heroku CLI version 10.8.1 and later.

There are several benefits to configuring with `heroku mcp:start`:

- No need to manage or expose your Heroku API key
- Uses your current Heroku CLI authentication context
- Works seamlessly with supported clients

#### Example configuration for [Claude Desktop](https://claude.ai/download):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "heroku mcp:start"
    }
  }
}
```

#### Example configuration for [Zed](https://github.com/zed-industries/zed):

```json
{
  "context_servers": {
    "heroku": {
      "command": {
        "path": "heroku",
        "args": ["mcp:start"]
      }
    }
  }
}
```

#### Example configuration for [Cursor](https://www.cursor.com/):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "heroku mcp:start"
    }
  }
}
```

#### Example configuration for [Windsurf](https://www.windsurf.com/):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "heroku mcp:start"
    }
  }
}
```

#### Example configuration for [Cline](https://cline.bot):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "heroku mcp:start"
    }
  }
}
```

#### Example configuration for [VSCode](https://code.visualstudio.com/):

```json
{
  "mcp": {
    "servers": {
      "heroku": {
        "type": "stdio",
        "command": "heroku",
        "args": ["mcp:start"]
      }
    }
  }
}
```

#### Example configuration for [Trae](https://trae.ai):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "heroku mcp:start"
    }
  }
}
```

> **Note:** When you use `heroku mcp:start`, the server authenticates using your current Heroku CLI session so you don't
> need to set the `HEROKU_API_KEY` environment variable. We recommend you use `heroku mcp:start`, but if you prefer to
> use an API key, you can use the alternate configuration below.

### Configure the Heroku Platform MCP Server with `npx -y @heroku/mcp-server`

You can also launch the Heroku Platform MCP Server using the `npx -y @heroku/mcp-server` command. This method requires
you to set the [`HEROKU_API_KEY`](https://devcenter.heroku.com/articles/heroku-mcp-server#authentication) environment
variable with your Heroku
[authorization token](https://devcenter.heroku.com/articles/authentication#retrieving-the-api-token).

#### Generating the `HEROKU_API_KEY`

Generate a Heroku authorization token with one of these methods:

- Use the Heroku CLI command:

  ```sh
    heroku authorizations:create
  ```

- Use an existing token in the CLI

  ```sh
    heroku auth:token
  ```

  Copy the token and use it as your `HEROKU_API_KEY` in the following steps.

- In your [Heroku Dashboard](https://dashboard.heroku.com/account/applications):
  1. Select your avatar, then select **Account Settings**.
  2. Open the Applications tab.
  3. Next to **Authorizations**, click **Create authorization**.

#### Example configuration for [Claude Desktop](https://claude.ai/download):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "npx",
      "args": ["-y", "@heroku/mcp-server"],
      "env": {
        "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
      }
    }
  }
}
```

#### Example configuration for [Zed](https://github.com/zed-industries/zed):

```json
{
  "context_servers": {
    "heroku": {
      "command": {
        "path": "npx",
        "args": ["-y", "@heroku/mcp-server"],
        "env": {
          "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
        }
      }
    }
  }
}
```

#### Example configuration for [Cursor](https://www.cursor.com/):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "npx -y @heroku/mcp-server",
      "env": {
        "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
      }
    }
  }
}
```

#### Example configuration for [Windsurf](https://www.windsurf.com/):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "npx",
      "args": ["-y", "@heroku/mcp-server"],
      "env": {
        "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
      }
    }
  }
}
```

#### Example configuration for [Cline](https://cline.bot):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "npx",
      "args": ["-y", "@heroku/mcp-server"],
      "env": {
        "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
      }
    }
  }
}
```

#### Example configuration for [VSCode](https://code.visualstudio.com/):

```json
{
  "mcp": {
    "servers": {
      "heroku": {
        "type": "stdio",
        "command": "npx",
        "args": ["-y", "@heroku/mcp-server"],
        "env": {
          "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
        }
      }
    }
  }
}
```

#### Example configuration for [Trae](https://trae.ai):

```json
{
  "mcpServers": {
    "heroku": {
      "command": "npx",
      "args": ["-y", "@heroku/mcp-server"],
      "env": {
        "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>"
      }
    }
  }
}
```

> **Note:** When you use `npx -y @heroku/mcp-server`, you must set the `HEROKU_API_KEY` environment variable with your
> Heroku authorization token.

## Available Tools

### Application Management

- `list_apps` - List Heroku apps you own or collaborate on. You can filter by personal, team, or space, or include all
  teams.
- `get_app_info` - Get detailed information about an app, including its owner, region, stack, dynos, add-ons, and
  collaborators.
- `create_app` - Create a new app with customizable settings for region, team, and space.
- `rename_app` - Rename an existing app. Its default domain and Git URL change.
- `deploy_to_heroku` - Deploy code to Heroku. If the app exists, the code is built and released as a new release. If
  not, the app is created from an `app.json` configuration, with its add-ons, dynos, team, and private space.
- `deploy_one_off_dyno` - Run code or commands in a new one-off dyno of an existing app, with the app's deployed code
  and config vars. Supports file creation and network access. The dyno is billed while it runs.

### Process & Dyno Management

- `ps_list` - List all dynos for an app.
- `ps_scale` - Scale the number of dynos up or down, or resize dynos. Omit the dyno argument to show the current
  formation.
- `ps_restart` - Restart a specific dyno, a process type, or all dynos. Briefly interrupts the affected dynos.

### Add-ons

- `list_addons` - List all add-ons for all apps or for a specific app.
- `get_addon_info` - Get detailed information about a specific add-on.
- `create_addon` - Provision a new add-on for an app. Billed to the app owner per plan.
- `list_addon_services` - List the add-on services available on Heroku.
- `list_addon_plans` - List the plans for an add-on service, with their prices.

### Maintenance & Logs

- `maintenance_on` - Enable maintenance mode for an app. Web requests get the maintenance page.
- `maintenance_off` - Disable maintenance mode for an app.
- `get_app_logs` - View an app's 100 most recent log lines, optionally filtered by dyno, process type, or source.

### Pipeline Management

- `pipelines_create` - Create a new pipeline with an existing app as its first app.
- `pipelines_promote` - Promote an app's current release to downstream apps in its pipeline (default: the next stage).
- `pipelines_list` - List the pipelines you can access.
- `pipelines_info` - Show a pipeline and its apps by stage.

### Team & Space Management

- `list_teams` - List teams you belong to.
- `list_private_spaces` - List the private spaces you can access.

### PostgreSQL Database Management

- `pg_psql` - Run SQL that changes data or schema.
- `pg_query` - Run a read-only SQL query in a read-only transaction.
- `pg_info` - Display detailed database information.
- `pg_ps` - View running queries and how long they have run.
- `pg_locks` - View queries holding exclusive locks.
- `pg_outliers` - Show the queries with the longest total execution time.
- `pg_outliers_reset` - Reset the query statistics `pg_outliers` reports.
- `pg_credentials` - List database credentials and their state.
- `pg_kill` - Cancel a query, or end its connection.
- `pg_maintenance` - Show database maintenance information. Requires Heroku CLI 11.0.0 or later.
- `pg_backups` - List database backups and schedules.
- `pg_upgrade` - Prepare, test, run or cancel a PostgreSQL version upgrade.

### AI (Heroku Managed Inference and Agents)

These tools are available only if the [Heroku AI CLI plugin](https://github.com/heroku/heroku-cli-plugin-ai) is
installed. The server checks for the plugin when it starts, so restart your MCP client after installing it:

```sh
heroku plugins:install @heroku/plugin-ai
```

- `list_ai_available_models` - List the AI models you can provision, with their types and supported regions.
- `provision_ai_model` - Provision an AI model add-on on an app. Billed by usage.
- `make_ai_inference` - Send an inference request to a provisioned AI model.

## Credential redaction

Tool output goes to the AI model and into your conversation transcript. By default, the server scrubs values that look
like credentials from every tool result before it leaves the server, and replaces each one with `[REDACTED]`. When
something is redacted, the result ends with a separate line such as
`[2 values that look like credentials were redacted.]`. On the tools that can reveal (below), the line adds
`Don't request a reveal unless the user asks for one.`

It covers Heroku API tokens; values under secret-looking names (`DATABASE_URL`, `*_TOKEN`, `*_SECRET`, `apiKey`,
`password`, ...), in `NAME=value` and `name: value` lines such as `heroku config`, `env` and YAML print (including after
a log prefix such as `app[web.1]:`), in JSON such as `heroku config --json` prints (`"PGPASSWORD": "..."`), and in
`name=value` pairs anywhere in a line, such as logfmt, prefixed log lines and `--token=...` flags; credentials in
connection URLs, `Authorization` and `Cookie` headers, JWTs, private key blocks, common third-party token prefixes
(GitHub, npm, AWS, Slack, Stripe, Anthropic) and sensitive URL query parameters (`code`, `sso`, `SAMLResponse`, ...).
The patterns and name rules come from [`@heroku/js-blanket`](https://github.com/heroku/js-blanket). Names are matched by
word, with or without separators (`TOKEN2`, `AWSKey`, `PGPASSWORD`), so `MAX_TOKENS`, `PASSENGERS`, `KEY_COUNT` and
`public_key` are left alone, and close calls are redacted (any upper-case variable ending in `_URL` or `_URI`, such as
`DEFAULT_URL`). Other URL names, such as `web_url` in `heroku apps:info --json`, keep their value, less any password or
token in it. It also applies to errors, and to the `message` and `data` fields of the deploy tools. Email addresses and
other personal data are not touched, so `pg_query` results with emails come back as they are.

Redaction is best-effort. It is not a security boundary against a determined model or a prompt injection. Known limits:

- Legacy UUID-style tokens and unprefixed tokens inside database rows can look like any other value, so they can pass.
  The same goes for values with no name in front of them: a table column named `secret`, or a connection URL cut short.
- In structured results, such as the `data` field of the deploy tools, a value is checked by what it looks like, not by
  the key it is under, so a plain value under `data.PGPASSWORD` can pass.
- `deploy_one_off_dyno` runs code you or the model supply, and `pg_psql` and `pg_query` run arbitrary SQL. Either can
  print a value in a form no pattern recognizes (encoded, split or reversed), so redaction cannot hold against them.
- Only the first 10 MB of each result is returned. The rest is dropped, not returned unscanned, and the result says how
  many characters were left out. A credential of up to 16 KB that crosses the cut is redacted whole.
- `make_ai_inference` with `output` writes the response to a file through the Heroku CLI. That file is **not** redacted,
  and the result says so.
- A model that can run other commands can encode, split or transform a value to get around pattern matching.

### Revealing a value

The tools `get_app_logs`, `pg_psql`, `pg_query`, `deploy_one_off_dyno`, `deploy_to_heroku`, `make_ai_inference`,
`get_addon_info` and `list_addons` accept an optional `revealCredentials` boolean. Setting it does not reveal anything
by itself. The server asks you, through an MCP form prompt, and only an explicit accept reveals the values:

- The prompt names the tool, the target app, and the SQL or command, and says how many values the output holds. It never
  shows the values.
- **Show once** reveals the output of that one call. The command is not run again; the result already in hand is
  returned.
- **Allow for 20 minutes** appears only for `pg_psql` and `pg_query`, when the owning app can be resolved. It skips the
  prompt for that tool and that app (for `other-app::DATABASE`, `other-app`) for 20 minutes, after which you are asked
  again. Grants are kept in memory only and end when the server process exits. Within the 20 minutes they apply to every
  chat the server process serves.
- Declining, dismissing, a prompt that errors or times out, and a client that cannot show forms all leave the output
  redacted. Error results (`isError`) are never revealed. The deploy tools report a failed deploy as `success: false`
  without `isError`, so its output can be revealed with consent like any other result.
- Each reveal logs one line to stderr with the tool, the app, how it was approved and the SQL or command (itself
  redacted, on one line), never the revealed values.

Whether a client shows the prompt, and how, is up to the client. Support for MCP form elicitation has not been confirmed
here for any particular client, so check yours before relying on it. A client that auto-accepts prompts, or a headless
run with no one watching, lets a reveal through without a person deciding.

### Environment variables

| Variable                                  | Effect                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HEROKU_MCP_ALLOW_CREDENTIAL_REVEAL=true` | `revealCredentials: true` reveals without asking. Only the exact value `true` counts. The server logs a line at startup, says so in its instructions to the model, adds a note to each revealed result, and logs one line per reveal (never the values). This gives **no protection** against a prompt injection that sets `revealCredentials`, since nobody is asked. |
| `HEROKU_MCP_REDACTION=off`                | Turns redaction off entirely, as a rollback for a false positive. There is no per-tool or per-pattern setting. Output is not redacted and the server logs that at startup. Heroku CLI errors the server logs to stderr stay redacted.                                                                                                                                  |

## Debugging

You can use the [MCP inspector](https://modelcontextprotocol.io/docs/tools/inspector) or the
[VS Code Run and Debug function](https://code.visualstudio.com/docs/debugtest/debugging#_start-a-debugging-session) to
run and debug the server.

1. Link the project as a global CLI using `npm link` from the project root.
2. Build with `npm run build:dev` or watch for file changes and build automatically with `npm run build:watch`.

### Use the MCP Inspector

Use the MCP inspector with no breakpoints in the code:

```
# Breakpoints are not available
npx @modelcontextprotocol/inspector heroku-mcp-server
```

Alternatively, if you installed the package in a specific directory or are actively developing on the Heroku MCP server:

```
cd /path/to/servers
npx @modelcontextprotocol/inspector dist/index.js
```

### Use the VS Code Run and Debug Function

Use the VS Code
[Run and Debug launcher](https://code.visualstudio.com/docs/debugtest/debugging#_start-a-debugging-session) with fully
functional breakpoints in the code:

1. Locate and select the run debug.
2. Select the configuration labeled "`MCP Server Launcher`" in the dropdown.
3. Select the run/debug button.

### VS Code / Cursor Debugging Setup

To set up local debugging with breakpoints:

1. Store your Heroku auth token in the VS Code user settings:
   - Open the Command Palette (Cmd/Ctrl + Shift + P).
   - Type `Preferences: Open User Settings (JSON)`.
   - Add the following snippet:

   ```json
   {
     "heroku.mcp.authToken": "your-token-here"
   }
   ```

2. Create or update `.vscode/launch.json`:

   ```json
   {
     "version": "0.2.0",
     "configurations": [
       {
         "type": "node",
         "request": "launch",
         "name": "MCP Server Launcher",
         "skipFiles": ["<node_internals>/**"],
         "program": "${workspaceFolder}/node_modules/@modelcontextprotocol/inspector/bin/cli.js",
         "outFiles": ["${workspaceFolder}/**/dist/**/*.js"],
         "env": {
           "HEROKU_API_KEY": "${config:heroku.mcp.authToken}",
           "DEBUG": "true"
         },
         "args": ["heroku-mcp-server"],
         "sourceMaps": true,
         "console": "integratedTerminal",
         "internalConsoleOptions": "neverOpen",
         "preLaunchTask": "npm: build:watch"
       },
       {
         "type": "node",
         "request": "attach",
         "name": "Attach to Debug Hook Process",
         "port": 9332,
         "skipFiles": ["<node_internals>/**"],
         "sourceMaps": true,
         "outFiles": ["${workspaceFolder}/dist/**/*.js"]
       },
       {
         "type": "node",
         "request": "attach",
         "name": "Attach to REPL Process",
         "port": 9333,
         "skipFiles": ["<node_internals>/**"],
         "sourceMaps": true,
         "outFiles": ["${workspaceFolder}/dist/**/*.js"]
       }
     ],
     "compounds": [
       {
         "name": "Attach to MCP Server",
         "configurations": ["Attach to Debug Hook Process", "Attach to REPL Process"]
       }
     ]
   }
   ```

3. Create `.vscode/tasks.json`:

   ```json
   {
     "version": "2.0.0",
     "tasks": [
       {
         "type": "npm",
         "script": "build:watch",
         "group": {
           "kind": "build",
           "isDefault": true
         },
         "problemMatcher": ["$tsc"]
       }
     ]
   }
   ```

4. (Optional) Set breakpoints in your TypeScript files.

5. Press F5 or use the **`Run and Debug`** sidebar.

Note: the debugger automatically builds your TypeScript files before launching.

## Environment Variables

The Heroku Platform MCP Server supports the following environment variables:

### `HEROKU_API_KEY`

Your Heroku authorization token. Required for authentication with the Heroku Platform.

### `MCP_SERVER_REQUEST_TIMEOUT`

Timeout in milliseconds for command execution. Defaults to 15000 (15 seconds) if not set.

Example configuration with custom timeout:

```json
{
  "mcpServers": {
    "heroku": {
      "command": "npx",
      "args": ["-y", "@heroku/mcp-server"],
      "env": {
        "HEROKU_API_KEY": "<YOUR_HEROKU_AUTH_TOKEN>",
        "MCP_SERVER_REQUEST_TIMEOUT": "30000"
      }
    }
  }
}
```

### `MCP_SERVER_IDLE_TIMEOUT`

Timeout in milliseconds of inactivity after which the underlying Heroku CLI process is shut down so an idle server does
not keep a CLI process running. The process is started on the first tool call and transparently restarted on the next
call after a teardown. Defaults to 300000 (5 minutes) if not set; set to `0` to disable idle teardown and keep the
process running for the lifetime of the server.
