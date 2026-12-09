import { expect } from 'chai';
import { toReadOnlyQuery } from './read-only-sql.js';

const PREFIX = 'BEGIN READ ONLY; SET LOCAL statement_timeout = 10000; SET LOCAL lock_timeout = 5000;';

describe('toReadOnlyQuery', () => {
  describe('accepts a single read-only statement', () => {
    for (const sql of [
      'SELECT * FROM users',
      "select id from users where name = 'O''Brien'",
      "WITH recent AS (SELECT * FROM orders WHERE created_at > now() - interval '1 day') SELECT count(*) FROM recent",
      'SHOW server_version',
      'EXPLAIN ANALYZE SELECT * FROM users',
      'TABLE users',
      'VALUES (1), (2)',
      'SELECT query FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10'
    ]) {
      it(sql, () => {
        expect(toReadOnlyQuery(sql)).to.equal(`${PREFIX} ${sql}`);
      });
    }
  });

  it('trims whitespace and drops one trailing semicolon', () => {
    expect(toReadOnlyQuery('  SELECT 1 ;  ')).to.equal(`${PREFIX} SELECT 1`);
  });

  it('refuses an empty query', () => {
    for (const sql of ['', '   ', ';']) {
      expect(() => toReadOnlyQuery(sql), JSON.stringify(sql)).to.throw('pg_query needs a SQL query.');
    }
  });

  // A second statement could end the read-only transaction before running a write.
  describe('refuses more than one statement', () => {
    for (const sql of [
      'SELECT 1; COMMIT; DROP TABLE users',
      'SELECT 1; SET TRANSACTION READ WRITE',
      "SELECT ';' AS semicolon",
      'SELECT 1 -- ; DROP TABLE users'
    ]) {
      it(sql, () => {
        expect(() => toReadOnlyQuery(sql)).to.throw('single statement');
      });
    }
  });

  describe('refuses statements that are not reads', () => {
    for (const sql of [
      'DELETE FROM users',
      'UPDATE users SET admin = true',
      'COMMIT',
      'CALL do_things()',
      'DO $$ BEGIN PERFORM 1; END $$',
      String.raw`\! rm -rf ~`,
      String.raw`\copy users TO 'users.csv'`,
      '/* comment */ SELECT 1',
      '-- comment\nSELECT 1',
      '(SELECT 1)',
      'SELECTED'
    ]) {
      it(JSON.stringify(sql), () => {
        expect(() => toReadOnlyQuery(sql)).to.throw(/single statement|only runs statements/);
      });
    }
  });

  describe('refuses functions a read-only transaction does not stop', () => {
    for (const sql of [
      'SELECT pg_terminate_backend(123)',
      'SELECT PG_CANCEL_BACKEND(123)',
      'SELECT pg_catalog.pg_terminate_backend(pid) FROM pg_stat_activity',
      'SELECT "pg_terminate_backend"(123)',
      'SELECT pg_stat_reset()',
      "SELECT pg_stat_reset_shared('bgwriter')",
      'SELECT pg_stat_statements_reset()',
      'SELECT _heroku.pg_stat_statements_reset()',
      "SELECT * FROM dblink('host=x', 'DELETE FROM users') AS t(x int)",
      "SELECT dblink_exec('DELETE FROM users')",
      "SELECT query_to_xml('DELETE FROM users RETURNING 1', true, true, '')",
      "SELECT * FROM ts_stat('SELECT 1')",
      'SELECT pg_reload_conf()',
      "SELECT pg_drop_replication_slot('slot')",
      'WITH x AS (SELECT pg_terminate_backend(1)) SELECT * FROM x',
      "SELECT ts_rewrite('a'::tsquery, 'SELECT ''a''::tsquery, ''b''::tsquery')",
      'SELECT pg_advisory_lock(1)',
      'SELECT pg_try_advisory_lock(1)',
      'SELECT pg_advisory_xact_lock(1)',
      "SELECT set_config('statement_timeout', '0', true)",
      "SELECT * FROM pg_logical_slot_get_changes('slot', NULL, NULL)",
      "SELECT 'pg_terminate_backend'"
    ]) {
      it(sql, () => {
        expect(() => toReadOnlyQuery(sql)).to.throw(/does not run .* read-only transaction/);
      });
    }
  });

  it('refuses Unicode-escaped identifiers, which could spell a blocked name', () => {
    expect(() => toReadOnlyQuery(String.raw`SELECT U&"pg_terminate_backen\0064"(1)`)).to.throw('Unicode-escaped');
    expect(() => toReadOnlyQuery(String.raw`SELECT u&'\0041'`)).to.throw('Unicode-escaped');
  });

  describe('allows names that merely contain or resemble a blocked word', () => {
    for (const sql of [
      'SELECT my_dblink_count FROM stats',
      'SELECT crosstab_report FROM reports',
      'SELECT slot_name, active FROM pg_replication_slots',
      'SELECT * FROM pg_stat_replication_slots'
    ]) {
      it(sql, () => {
        expect(toReadOnlyQuery(sql)).to.equal(`${PREFIX} ${sql}`);
      });
    }
  });
});
