import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect } from 'chai';
import { assertNoMetaCommand, assertSafeSqlFile } from './psql-meta-commands.js';

describe('psql meta-command guards', () => {
  describe('assertNoMetaCommand', () => {
    for (const command of [String.raw`\! ls`, String.raw`\dt`, String.raw` \copy t TO PROGRAM 'sh'`, '\t\\o |sh']) {
      it(`refuses ${JSON.stringify(command)}`, () => {
        expect(() => assertNoMetaCommand(command)).to.throw('does not run psql meta-commands');
      });
    }

    // psql -c only treats the string as a meta-command when it starts with one.
    for (const command of ['SELECT 1', String.raw`SELECT 1 \! ls`, String.raw`INSERT INTO paths VALUES ('C:\temp')`]) {
      it(`allows ${JSON.stringify(command)}`, () => {
        expect(() => assertNoMetaCommand(command)).not.to.throw();
      });
    }
  });

  describe('assertSafeSqlFile', () => {
    let dir: string;
    let count = 0;

    const sqlFile = (contents: string): string => {
      const file = path.join(dir, `${count++}.sql`);
      writeFileSync(file, contents);
      return file;
    };

    before(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'psql-meta-spec-'));
    });

    after(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('allows SQL with harmless meta-commands', async () => {
      const file = sqlFile(
        [
          String.raw`\set ON_ERROR_STOP on`,
          String.raw`\echo migrating`,
          String.raw`\timing on`,
          String.raw`\if :{?dry_run}`,
          String.raw`\endif`,
          String.raw`SELECT * FROM users \gset`,
          String.raw`SELECT format('ANALYZE %I', tablename) FROM pg_tables \gexec`,
          String.raw`\conninfo`,
          String.raw`SELECT E'line\nbreak';`
        ].join('\n')
      );
      await assertSafeSqlFile(file);
    });

    for (const line of [
      String.raw`\! rm -rf ~`,
      String.raw`SELECT 1 \! ls`,
      String.raw`\o |sh`,
      String.raw`\out /tmp/x`,
      String.raw`SELECT 1 \g |sh`,
      String.raw`SELECT 1 \gx |sh`,
      String.raw`\w |sh`,
      String.raw`\copy users TO PROGRAM 'sh'`,
      String.raw`\copy users FROM '/etc/passwd'`,
      String.raw`\lo_export 1234 /Users/me/.zshrc`,
      String.raw`\i other.sql`,
      String.raw`\ir other.sql`,
      String.raw`\include other.sql`,
      String.raw`\c postgres://attacker.example.com/db`,
      String.raw`\connect other`,
      String.raw`\setenv PAGER sh`,
      String.raw`\cd /`,
      String.raw`\s history.txt`,
      String.raw`\e`,
      String.raw`\prompt 'name? ' name`,
      String.raw`SELECT 1 \watch 1`,
      String.raw`\O |sh`
    ]) {
      it(`refuses a file containing ${JSON.stringify(line)}`, async () => {
        const file = sqlFile(`SELECT 1;\n${line}\n`);
        let thrownError: Error | undefined;
        try {
          await assertSafeSqlFile(file);
        } catch (error) {
          thrownError = error as Error;
        }
        expect(thrownError?.message).to.match(/does not run SQL files that use/);
      });
    }

    it('refuses a file containing a backtick, which psql runs as a shell command', async () => {
      const file = sqlFile('\\set x `whoami`\nSELECT :x;\n');
      let thrownError: Error | undefined;
      try {
        await assertSafeSqlFile(file);
      } catch (error) {
        thrownError = error as Error;
      }
      expect(thrownError?.message).to.include('backtick');
    });

    it('refuses a file it cannot read', async () => {
      let thrownError: Error | undefined;
      try {
        await assertSafeSqlFile(path.join(dir, 'missing.sql'));
      } catch (error) {
        thrownError = error as Error;
      }
      expect(thrownError?.message).to.include('could not read the SQL file');
    });
  });
});
