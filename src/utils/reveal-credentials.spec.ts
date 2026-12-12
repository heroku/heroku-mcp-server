import { expect } from 'chai';

import {
  describeRequest,
  isRevealTool,
  resolveTarget,
  REVEAL_CREDENTIALS_DESCRIPTION,
  REVEAL_TOOLS,
  SESSION_GRANT_TOOLS,
  UNRESOLVED
} from './reveal-credentials.js';

const TOKEN = ['HR', 'KU-', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'].join('');

describe('reveal-credentials', () => {
  it('lists the eight reveal tools and limits session grants to the pg tools', () => {
    expect([...REVEAL_TOOLS]).to.have.members([
      'get_app_logs',
      'pg_psql',
      'pg_query',
      'deploy_one_off_dyno',
      'deploy_to_heroku',
      'make_ai_inference',
      'get_addon_info',
      'list_addons'
    ]);
    expect([...SESSION_GRANT_TOOLS]).to.have.members(['pg_psql', 'pg_query']);
    expect(isRevealTool('list_apps')).to.equal(false);
    expect(isRevealTool('pg_query')).to.equal(true);
  });

  it('describes the field in the plan wording', () => {
    expect(REVEAL_CREDENTIALS_DESCRIPTION).to.match(/user/i);
    expect(REVEAL_CREDENTIALS_DESCRIPTION).to.match(/redact/i);
  });

  describe('resolveTarget', () => {
    it('uses the app argument for pg tools', () => {
      expect(resolveTarget('pg_query', { app: 'my-app' })).to.deep.equal({ app: 'my-app', label: 'my-app' });
    });

    it('uses the owning app of an APP::DB database argument', () => {
      expect(resolveTarget('pg_psql', { app: 'my-app', database: 'other-app::DATABASE' }).app).to.equal('other-app');
    });

    it('ignores a database argument without an app prefix', () => {
      expect(resolveTarget('pg_query', { app: 'my-app', database: 'HEROKU_POSTGRESQL_AQUA' }).app).to.equal('my-app');
    });

    it('uses name for the deploy tools', () => {
      expect(resolveTarget('deploy_to_heroku', { name: 'my-app' }).app).to.equal('my-app');
      expect(resolveTarget('deploy_one_off_dyno', { name: 'my-app' }).app).to.equal('my-app');
    });

    it('labels list_addons all without an owning app', () => {
      expect(resolveTarget('list_addons', { all: true })).to.deep.equal({ label: '(all accessible apps)' });
      expect(resolveTarget('list_addons', { app: 'my-app' }).app).to.equal('my-app');
    });

    it('treats names that break Heroku app-name rules as unresolved', () => {
      for (const bad of ['', 'My-App', 'a', '-app', 'app-', 'my app\nTool: x', 'x'.repeat(31), undefined, 5]) {
        expect(resolveTarget('get_app_logs', { app: bad }), String(bad)).to.deep.equal({ label: UNRESOLVED });
      }

      expect(resolveTarget('pg_query', { app: 'my-app', database: 'Bad App::DB' }).app).to.equal(undefined);
    });
  });

  describe('describeRequest', () => {
    it('shows the SQL on one line, truncated, with credentials redacted', () => {
      const sql = `select '${TOKEN}'\n-- ${'x'.repeat(400)}`;
      const [line] = describeRequest('pg_query', { command: sql });
      expect(line.startsWith('SQL: ')).to.equal(true);
      expect(line).to.not.include('\n');
      expect(line).to.not.include(TOKEN);
      expect(line.length).to.be.lessThan(260);
      expect(line.endsWith('...')).to.equal(true);
    });

    it('redacts before it shortens, so a value cut at the limit does not show its start', () => {
      const url = ['postgres', '://admin:', 'Sup3rSecretPassw0rd', '@db.example.com:5432/d1'].join('');
      // 8 + 166 + 4 characters, then 'postgres://admin:' (17) and 5 characters of the password.
      const sql = `select '${'a'.repeat(166)}', '${url}'`;
      const [line] = describeRequest('pg_query', { command: sql });
      expect(line).to.not.include('Sup3r');
      expect(line).to.not.include('admin:');
    });

    it('shows the database argument and the dyno command', () => {
      expect(describeRequest('pg_psql', { command: 'select 1', database: 'other-app::DB' })).to.deep.equal([
        'SQL: select 1',
        'Database: other-app::DB'
      ]);
      expect(describeRequest('deploy_one_off_dyno', { command: 'node x.js' })).to.deep.equal(['Command: node x.js']);
    });

    it('returns nothing for tools with no detail to show', () => {
      expect(describeRequest('list_addons', { all: true })).to.deep.equal([]);
    });

    it('strips control characters that could forge extra lines', () => {
      const [line] = describeRequest('deploy_one_off_dyno', { command: 'a\u2028Tool: forged\r\nTarget: x' });
      expect(/[\n\r\u2028]/.test(line)).to.equal(false);
    });
  });
});
