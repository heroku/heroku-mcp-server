/**
 * Clients decide how to approve a tool call from its MCP annotations, so these tests lock down
 * what `tools/list` advertises for every registered tool. They mirror `@heroku/mcp-core`'s
 * `tool-annotations.test.ts` and mcp-portal's `wireContract.test.ts`, and read the hints off the
 * wire rather than the table, so a tool registered without `toolMetadata` fails here.
 */
import { expect } from 'chai';
import sinon from 'sinon';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { HerokuREPL } from './repl/heroku-cli-repl.js';
import { registerTools } from './register-tools.js';
import { CONFIRMATION_COPY, TOOL_ANNOTATIONS, type ToolName } from './utils/tool-annotations.js';

const AI_TOOLS = ['list_ai_available_models', 'provision_ai_model', 'make_ai_inference'];

// Can delete a resource or data, interrupt or overwrite one, run arbitrary code or SQL, or incur charges.
const DESTRUCTIVE_TOOLS = [
  'rename_app',
  'maintenance_on',
  'maintenance_off',
  'create_addon',
  'pg_psql',
  'pg_outliers_reset',
  'pg_kill',
  'pg_upgrade',
  'ps_scale',
  'ps_restart',
  'pipelines_promote',
  'deploy_to_heroku',
  'deploy_one_off_dyno',
  'provision_ai_model',
  'make_ai_inference'
];

// Mutating but not destructive.
const ADDITIVE_TOOLS = ['create_app', 'pipelines_create'];

const listTools = async (includeAiTools: boolean): Promise<Tool[]> => {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTools(server, sinon.createStubInstance(HerokuREPL), { includeAiTools });
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
    await server.close();
  }
};

describe('registered tools', () => {
  let tools: Tool[];

  before(async () => {
    tools = await listTools(true);
  });

  afterEach(() => {
    sinon.restore();
  });

  it('registers one tool per annotation entry', () => {
    expect(tools.map(({ name }) => name)).to.have.members(Object.keys(TOOL_ANNOTATIONS));
  });

  it('leaves the AI tools out when @heroku/plugin-ai is not installed', async () => {
    const names = (await listTools(false)).map(({ name }) => name);
    for (const name of AI_TOOLS) expect(names, name).to.not.include(name);
    expect(names).to.have.lengthOf(tools.length - AI_TOOLS.length);
  });

  it('gives every tool a valid name, a title and both boolean safety hints', () => {
    for (const { name, title, annotations } of tools) {
      expect(name, name).to.match(/^[a-z][a-z0-9_]{0,63}$/);
      expect(title, `${name} title`).to.match(/\S/);
      expect(annotations?.title, `${name} annotations.title`).to.equal(title);
      expect(annotations?.readOnlyHint, `${name} readOnlyHint`).to.be.a('boolean');
      expect(annotations?.destructiveHint, `${name} destructiveHint`).to.be.a('boolean');
    }
  });

  // Catches a tool registered with another tool's metadata, which the hint checks miss when the
  // two rows have the same hints.
  it("advertises each tool's own table row", () => {
    for (const { name, title, annotations } of tools) {
      const row = TOOL_ANNOTATIONS[name as ToolName];
      expect(row, name).to.exist;
      expect(title, name).to.equal(row.title);
      expect(annotations, name).to.deep.equal(row);
    }
  });

  it('never marks a read-only tool destructive', () => {
    for (const { name, annotations } of tools) {
      if (annotations?.readOnlyHint) expect(annotations.destructiveHint, name).to.equal(false);
    }
  });

  it('marks exactly the dangerous tools destructive', () => {
    const destructive = tools.filter(({ annotations }) => annotations?.destructiveHint).map(({ name }) => name);
    expect(destructive).to.have.members(DESTRUCTIVE_TOOLS);
  });

  it('marks every other tool read-only except the additive writes', () => {
    const mutating = tools.filter(({ annotations }) => !annotations?.readOnlyHint).map(({ name }) => name);
    expect(mutating).to.have.members([...DESTRUCTIVE_TOOLS, ...ADDITIVE_TOOLS]);
  });

  // Clients that ignore the hint, or have auto-approved the tool, only see the description.
  it('tells the model to confirm with the user in every destructive tool description', () => {
    for (const { name, description, annotations } of tools) {
      if (annotations?.destructiveHint) expect(description, name).to.include(CONFIRMATION_COPY);
      else expect(description, name).to.not.include(CONFIRMATION_COPY);
    }
  });

  it('gives every tool a distinct title', () => {
    const titles = tools.map(({ title }) => title);
    expect(new Set(titles).size).to.equal(titles.length);
  });
});
