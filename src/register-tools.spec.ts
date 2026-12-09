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
import { CONFIRMATION_COPY, TOOL_ANNOTATIONS } from './utils/tool-annotations.js';

const AI_TOOLS = ['list_ai_available_models', 'provision_ai_model', 'make_ai_inference'];

// `registerPipelinesTool` has an entry, but `registerTools` doesn't register it.
const UNREGISTERED = new Set(['pipelines']);

// Can delete a resource, interrupt or overwrite one, run arbitrary code or SQL, or incur charges.
const DESTRUCTIVE_TOOLS = [
  'rename_app',
  'maintenance_on',
  'maintenance_off',
  'create_addon',
  'pg_psql',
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
const ADDITIVE_TOOLS = ['create_app', 'pipelines_create', 'pg_outliers'];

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
    const expected = Object.keys(TOOL_ANNOTATIONS).filter((name) => !UNREGISTERED.has(name));
    expect(tools.map(({ name }) => name)).to.have.members(expected);
  });

  it('leaves the AI tools out when @heroku/plugin-ai is not installed', async () => {
    const names = (await listTools(false)).map(({ name }) => name);
    expect(names).to.not.include.members(AI_TOOLS);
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
