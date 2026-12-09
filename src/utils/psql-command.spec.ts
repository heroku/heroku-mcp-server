import { expect } from 'chai';
import { assertNoMetaCommand, toSingleLine } from './psql-command.js';

describe('psql command helpers', () => {
  describe('toSingleLine', () => {
    it('returns single-line SQL unchanged, including a trailing "--" comment', () => {
      expect(toSingleLine('SELECT 1 -- note', 'pg_psql')).to.equal('SELECT 1 -- note');
    });

    it('joins lines with spaces', () => {
      expect(toSingleLine('SELECT *\nFROM users\nWHERE id = 1', 'pg_query')).to.equal(
        'SELECT * FROM users WHERE id = 1'
      );
    });

    it('allows /* */ comments across lines', () => {
      expect(toSingleLine('DELETE FROM users /* stale */\nWHERE id = 1', 'pg_psql')).to.equal(
        'DELETE FROM users /* stale */ WHERE id = 1'
      );
    });

    // Joined, the comment would swallow the WHERE clause and delete every row.
    it('refuses multi-line SQL with a "--" comment', () => {
      expect(() => toSingleLine('DELETE FROM users -- stale\nWHERE id = 1', 'pg_psql')).to.throw(
        'pg_psql joins the lines'
      );
    });

    it('refuses "--" in multi-line SQL even inside a string', () => {
      expect(() => toSingleLine("SELECT '--'\nFROM users", 'pg_query')).to.throw('pg_query joins the lines');
    });
  });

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
});
