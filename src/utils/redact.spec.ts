import { expect } from 'chai';

import {
  isSensitiveName,
  mapStrings,
  MAX_SCAN_CHARS,
  REDACTED,
  redactError,
  redactText,
  redactValue
} from './redact.js';

/*
 * Every fake credential is built from pieces so the source never holds a string that secret scanners
 * (GitHub push protection included) recognize.
 */
const GITHUB = ['gh', 'p_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('');
const NPM = ['np', 'm_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join('');
const AWS = ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
const SLACK = ['xo', 'xb-', '1234567890-1234567890123-abcdefghijklmnopqrstuvwx'].join('');
const STRIPE = ['sk', '_live_', 'a1B2c3D4e5F6g7H8i9J0k1L2'].join('');
const HEROKU = ['HR', 'KU-', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'].join('');
const JWT = ['eyJ', 'hbGciOiJIUzI1NiJ9', '.eyJ', 'zdWIiOiJmYWtlLXVzZXIifQ', '.', 'c2lnbmF0dXJlLWZvci10ZXN0cw'].join('');
const BEARER = ['Bearer ', 'fakeAccessToken', '0123456789'].join('');
const PEM = [
  '-----BEGIN ',
  'PRIVATE KEY-----\\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\\n',
  '-----END ',
  'PRIVATE KEY-----'
].join('');

describe('redactText', () => {
  describe('credentials', () => {
    const cases: Array<[string, string, string]> = [
      ['a GitHub token', `pushed with ${GITHUB} today`, GITHUB],
      ['an npm token', `//registry.npmjs.org/:_authToken=${NPM}`, NPM],
      ['an AWS access key id', `aws key ${AWS} found`, AWS],
      ['a Slack token', `slack ${SLACK} end`, SLACK],
      ['a Stripe key', `stripe ${STRIPE} end`, STRIPE],
      ['a Heroku API token', `token ${HEROKU} end`, HEROKU],
      ['a JWT', `session ${JWT} end`, JWT],
      ['an Authorization header', `Authorization: ${BEARER}`, BEARER.slice('Bearer '.length)],
      [
        'a Cookie header',
        'Cookie: _session_id=0123456789abcdef0123456789abcdef; theme=dark',
        '0123456789abcdef0123456789abcdef'
      ],
      ['a URL password', 'DATABASE=postgres://admin:s3cr3tPassw0rd@db.example.com:5432/app', 's3cr3tPassw0rd'],
      ['a PEM private key', `key: ${PEM}`, 'MIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA'],
      ['an access_token parameter', 'GET /cb?access_token=abc123def456ghi789 HTTP/1.1', 'abc123def456ghi789']
    ];

    for (const [label, input, secret] of cases) {
      it(`redacts ${label}`, () => {
        const { text, count } = redactText(input);
        expect(text).to.not.include(secret);
        expect(text).to.include(REDACTED);
        expect(count).to.be.greaterThan(0);
      });
    }
  });

  describe('sample output', () => {
    it('redacts credentials in heroku logs and keeps the rest', () => {
      const logs = [
        '2026-12-11T10:00:00.123456+00:00 app[web.1]: Started GET "/" for 10.0.0.1',
        `2026-12-11T10:00:01.000000+00:00 app[web.1]: Authorization: ${BEARER}`,
        '2026-12-11T10:00:02.000000+00:00 heroku[router]: at=info method=GET path="/cb?code=oauthCodeValue123&state=xyz" host=x.herokuapp.com request_id=3f1c2b5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f status=200',
        `2026-12-11T10:00:03.000000+00:00 app[web.1]: using ${GITHUB} for deploy`
      ].join('\n');
      const { text, count } = redactText(logs);
      expect(text).to.not.include('fakeAccessToken0123456789');
      expect(text).to.not.include('oauthCodeValue123');
      expect(text).to.not.include(GITHUB);
      expect(count).to.equal(3);
      expect(text).to.include('app[web.1]: Started GET "/" for 10.0.0.1');
      expect(text).to.include('state=xyz');
      expect(text).to.include('request_id=3f1c2b5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f');
    });

    it('redacts a token in a psql result', () => {
      const psql = [
        ' id |      name      |                  token',
        '----+----------------+------------------------------------------',
        ` 1  | deploy-bot     | ${GITHUB}`,
        ' 2  | someone@x.test | not-a-secret',
        '(2 rows)'
      ].join('\n');
      const { text, count } = redactText(psql);
      expect(text).to.not.include(GITHUB);
      expect(text).to.include('someone@x.test');
      expect(text).to.include('(2 rows)');
      expect(count).to.equal(1);
    });

    it('redacts the sensitive lines of env and heroku config output', () => {
      const env = [
        'PATH=/usr/local/bin:/usr/bin',
        'DYNO=run.1234',
        'WEB_CONCURRENCY=2',
        'FAKE_API_TOKEN=plainlookingvalue',
        'SECRET_KEY_BASE=0123456789abcdef',
        'export DB_PASSWORD="hunter2"',
        'REDIS_URL=redis://redis.example.com:6379',
        '=== my-app Config Vars',
        'STRIPE_API_KEY:        plainlookingvalue2',
        'LANG:                  en_US.UTF-8'
      ].join('\n');
      const { text, count } = redactText(env);
      for (const secret of [
        'plainlookingvalue',
        'plainlookingvalue2',
        '0123456789abcdef',
        'hunter2',
        'redis.example.com'
      ]) {
        expect(text, secret).to.not.include(secret);
      }

      expect(text).to.include('FAKE_API_TOKEN=[REDACTED]');
      expect(text).to.include('STRIPE_API_KEY:        [REDACTED]');
      expect(text).to.include('PATH=/usr/local/bin:/usr/bin');
      expect(text).to.include('WEB_CONCURRENCY=2');
      expect(text).to.include('LANG:                  en_US.UTF-8');
      expect(count).to.equal(5);
    });
  });

  describe('values that must survive', () => {
    const survivors = [
      '2026-12-11T10:00:00.123456+00:00',
      '1765447200000',
      '{"max_tokens":256,"temperature":0.2}',
      'max_tokens=256',
      'request_id=3f1c2b5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f',
      'release 9d3c1a7b2e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b',
      'app[web.1]: Started GET "/"',
      'Basic size dynos cost $7/month',
      'The key to the problem is the token bucket',
      'status_code=500 hotpath=1',
      'https://example.com:443/users/a/profile'
    ];

    // Known false positive in @heroku/js-blanket's URL-password pattern, which reads `443/u/a` as
    // `user:password`. It fails safe (over-redacts). Update this when js-blanket fixes it.
    it('over-redacts a URL with a port and an @ in the path (known upstream false positive)', () => {
      expect(redactText('https://example.com:443/u/a@b.com')).to.deep.equal({
        text: 'https://[REDACTED]@b.com',
        count: 1
      });
    });

    for (const input of survivors) {
      it(`leaves ${JSON.stringify(input)} alone`, () => {
        expect(redactText(input)).to.deep.equal({ text: input, count: 0 });
      });
    }

    it('leaves emails alone: only credentials are redacted, never PII', () => {
      const rows = 'ada@example.com | +1 555-123-4567 | 123-45-6789';
      expect(redactText(rows)).to.deep.equal({ text: rows, count: 0 });
    });
  });

  describe('query parameters', () => {
    it('redacts the parameters heroku-fetch redacts and js-blanket does not', () => {
      const input =
        '/x?code=c0de1&key=k3y1&auth=au7h1&sso=s5o1&assertion=as3rt&saml=sam1&nonce=n0nc3&otp=123456&state=keep';
      const { text, count } = redactText(input);
      expect(text).to.equal(
        '/x?code=[REDACTED]&key=[REDACTED]&auth=[REDACTED]&sso=[REDACTED]&assertion=[REDACTED]&saml=[REDACTED]&nonce=[REDACTED]&otp=[REDACTED]&state=keep'
      );
      expect(count).to.equal(8);
    });

    it('matches a whole name segment, so sso_token is redacted and hotpath is not', () => {
      expect(redactText('?sso_token=abc&hotpath=abc').text).to.equal('?sso_token=[REDACTED]&hotpath=abc');
    });

    it('keeps names that only contain a sensitive word, and redacts SAMLResponse', () => {
      expect(redactText('/cb?public_key=pk&key_id=1&code_challenge=cc&SAMLResponse=PHNhbWw+&state=s')).to.deep.equal({
        text: `/cb?public_key=pk&key_id=1&code_challenge=cc&SAMLResponse=${REDACTED}&state=s`,
        count: 1
      });
    });
  });

  describe('counts', () => {
    it('counts each value once', () => {
      expect(redactText(`${GITHUB} and ${NPM} and ${AWS}`).count).to.equal(3);
    });

    it('counts a DATABASE_URL line once, not once per pattern', () => {
      expect(redactText('DATABASE_URL=postgres://u:p4ssw0rd@h.example.com/db').count).to.equal(1);
    });

    it('counts a value under a sensitive name once, however many patterns match it', () => {
      for (const text of [
        'X_URL=https://abc@h.example.com/1',
        'SENTRY_DSN: https://abc123@o1.ingest.example.com/2',
        'PASSWORD=abc tail',
        `HEROKU_API_KEY=${HEROKU} is set`
      ]) {
        expect(redactText(text).count, text).to.equal(1);
      }
    });

    it('does not count text that already is the marker', () => {
      const already = `Authorization: Bearer ${REDACTED}\nSet-Cookie: sid=${REDACTED}\nAPI_TOKEN=${REDACTED}`;
      expect(redactText(already)).to.deep.equal({ text: already, count: 0 });
    });

    it('cannot be inflated by repeating the marker', () => {
      const text = `${GITHUB} ${REDACTED} ${REDACTED} ${REDACTED}`.repeat(1);
      expect(redactText(text).count).to.equal(1);
    });

    it('counts nothing on a second pass', () => {
      const once = redactText(`log ${GITHUB} Authorization: ${BEARER}`);
      expect(redactText(once.text).count).to.equal(0);
    });
  });

  describe('private keys', () => {
    const MULTILINE_PEM = [
      '-----BEGIN RSA ',
      'PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\nq7BFUvzEXAMPLEbody2ndLine0123456789abcdefABCDEF==\n',
      '-----END RSA ',
      'PRIVATE KEY-----'
    ].join('');

    for (const [label, text] of [
      ['an env line with a sensitive name', `SSH_PRIVATE_KEY=${MULTILINE_PEM}\nNEXT=1`],
      ['an env line with a plain name', `FOO=${MULTILINE_PEM}\nNEXT=1`],
      ['a quoted env value', `SSH_PRIVATE_KEY="${MULTILINE_PEM}"\nNEXT=1`],
      ['an inline pair', `app[web.1]: private_key=${MULTILINE_PEM}\nNEXT=1`]
    ]) {
      it(`redacts the whole body of a multi-line key in ${label}`, () => {
        const { text: out, count } = redactText(text);
        expect(out).to.not.include('MIIBVQIBADAN');
        expect(out).to.not.include('body2ndLine');
        expect(out).to.not.include('-----END');
        expect(out).to.include('NEXT=1');
        expect(count).to.equal(1);
      });
    }

    for (const [label, text] of [
      ['a prefix before the key in an env line', `SECRET_KEY=base64:${MULTILINE_PEM}\nNEXT=1`],
      ['a prefix before the key in a name: value line', `PRIVATE_KEY: base64:${MULTILINE_PEM}\nNEXT=1`],
      ['a prefix before the key in a quoted value', `API_KEY="x${MULTILINE_PEM}"\nNEXT=1`]
    ]) {
      it(`redacts the whole body of a multi-line key after ${label}`, () => {
        const { text: out } = redactText(text);
        expect(out).to.not.include('base64:');
        expect(out).to.not.include('MIIBVQIBADAN');
        expect(out).to.not.include('body2ndLine');
        expect(out).to.not.include('-----END');
        expect(out).to.include('NEXT=1');
      });
    }
  });

  describe('JSON text', () => {
    it('redacts values by name in JSON, as heroku config --json prints it', () => {
      const vars = {
        SECRET_KEY_BASE: 'abc123',
        STRIPE_KEY: 'plainlookingvalue',
        PGPASSWORD: 'hunter2',
        LANG: 'en_US.UTF-8'
      };
      const config = JSON.stringify(vars, null, 2);
      const { text, count } = redactText(config);
      expect(JSON.parse(text)).to.deep.equal({
        SECRET_KEY_BASE: REDACTED,
        STRIPE_KEY: REDACTED,
        PGPASSWORD: REDACTED,
        LANG: 'en_US.UTF-8'
      });
      expect(count).to.equal(3);
    });

    it('redacts config var URLs in JSON and keeps the app URLs of heroku apps:info --json', () => {
      const info = JSON.stringify({
        app: { web_url: 'https://myapp.herokuapp.com/', git_url: 'https://git.heroku.com/myapp.git' },
        links: [{ url: 'https://example.com/x', callbackUrl: 'https://example.com/cb' }],
        config: {
          HEROKU_POSTGRESQL_RED_URL: 'postgres://h.example.com/db',
          SLACK_WEBHOOK_URL: 'https://example.com/T1/B2/c3'
        }
      });
      const { text, count } = redactText(info);
      expect(JSON.parse(text)).to.deep.equal({
        app: { web_url: 'https://myapp.herokuapp.com/', git_url: 'https://git.heroku.com/myapp.git' },
        links: [{ url: 'https://example.com/x', callbackUrl: 'https://example.com/cb' }],
        config: { HEROKU_POSTGRESQL_RED_URL: REDACTED, SLACK_WEBHOOK_URL: REDACTED }
      });
      expect(count).to.equal(2);
    });

    it('redacts JSON on one line and keeps the other values', () => {
      expect(redactText('{"password":"hunter2","max_tokens":5}')).to.deep.equal({
        text: `{"password":"${REDACTED}","max_tokens":5}`,
        count: 1
      });
    });
  });

  describe('name=value pairs inside a line', () => {
    for (const [label, text, secret] of [
      ['a logfmt password', 'at=info user=alice password=hunter2hunter2 status=200', 'hunter2hunter2'],
      [
        'an env var in a prefixed log line',
        '2026-12-11T10:00:00+00:00 app[web.1]: SECRET_KEY=abc123def456',
        'abc123def456'
      ],
      ['a CLI flag', 'running: deploy --token=abc123def456 --app my-app', 'abc123def456'],
      ['a double-quoted value', 'config api_key="abc 123 def"', 'abc 123 def'],
      ['a single-quoted value', "set client_secret='abc123def456'", 'abc123def456'],
      ['a camelCase name', 'auth apiKey=abc123def456 ok', 'abc123def456'],
      ['a dashed name', 'header x-api-key=abc123def456', 'abc123def456'],
      ['a value in a query string', 'GET /cb?state=1&client_secret=abc123def456&x=1', 'abc123def456']
    ]) {
      it(`redacts ${label}`, () => {
        const { text: out, count } = redactText(text);
        expect(out).to.not.include(secret);
        expect(count).to.equal(1);
      });
    }

    it('keeps the text around a redacted pair', () => {
      expect(redactText('at=info password=hunter2hunter2 status=200').text).to.equal(
        `at=info password=${REDACTED} status=200`
      );
    });

    it('redacts an unquoted value up to whitespace, even when it contains separators', () => {
      expect(redactText('app[web.1]: starting with --db-password=Xy7;Qz9&mK,a<b>c now')).to.deep.equal({
        text: `app[web.1]: starting with --db-password=${REDACTED} now`,
        count: 1
      });
    });

    it('stops at & in a query string, where it separates parameters', () => {
      expect(redactText('GET /cb?state=1&client_secret=abc123def456&x=1').text).to.equal(
        `GET /cb?state=1&client_secret=${REDACTED}&x=1`
      );
    });

    it('redacts a quoted value with no closing quote to the end of the line', () => {
      expect(redactText('app[web.1]: token="abc123 truncated\nnext=1')).to.deep.equal({
        text: `app[web.1]: token="${REDACTED}\nnext=1`,
        count: 1
      });
      expect(redactText("app[web.1]: token='abc123 truncated").text).to.equal(`app[web.1]: token='${REDACTED}`);
    });

    it('redacts a quoted value of any length', () => {
      const long = 'a'.repeat(5000);
      expect(redactText(`app[web.1]: TOKEN="${long}" ok`)).to.deep.equal({
        text: `app[web.1]: TOKEN="${REDACTED}" ok`,
        count: 1
      });
    });

    it('leaves an empty value alone', () => {
      expect(redactText('app[web.1]: password="" ok')).to.deep.equal({ text: 'app[web.1]: password="" ok', count: 0 });
    });
  });

  describe('shell-quoted values', () => {
    it('redacts a value with an escaped quote whole', () => {
      expect(redactText("SECRET='a'\\''b c d'")).to.deep.equal({ text: `SECRET=${REDACTED}`, count: 1 });
      expect(redactText("export API_TOKEN='it'\\''s a secret' && run").text).to.equal(
        `export API_TOKEN=${REDACTED} && run`
      );
    });
  });

  describe('name: value lines in any case', () => {
    for (const [label, text, expected] of [
      ['a lower-case name', 'password: hunter2', `password: ${REDACTED}`],
      ['a camelCase name', 'apiKey: abc123', `apiKey: ${REDACTED}`],
      ['a capitalized name', 'Password: hunter2', `Password: ${REDACTED}`],
      ['an indented YAML key', '  client_secret: abc123', `  client_secret: ${REDACTED}`],
      ['a name after a log prefix', 'app[web.1]: DB_PASSWORD: x', `app[web.1]: DB_PASSWORD: ${REDACTED}`],
      [
        'a name after a timestamped log prefix',
        '2026-12-11T10:00:00+00:00 app[web.1]: password: Sup3rSecret',
        `2026-12-11T10:00:00+00:00 app[web.1]: password: ${REDACTED}`
      ]
    ]) {
      it(`redacts ${label}`, () => {
        expect(redactText(text)).to.deep.equal({ text: expected, count: 1 });
      });
    }

    for (const text of ['Error: connection refused', 'app[web.1]: Status: ok', 'heroku[router]: at=info path="/"']) {
      it(`leaves ${JSON.stringify(text)} alone`, () => {
        expect(redactText(text)).to.deep.equal({ text, count: 0 });
      });
    }
  });

  describe('sensitive names', () => {
    const benign = [
      'PASSENGERS',
      'MONKEY',
      'KEYSPACE',
      'KEY_COUNT',
      'MAX_TOKENS',
      'PUBLIC_KEY',
      'PUBLIC_KEY_ID',
      'AWS_ACCESS_KEY_ID',
      'PASS_THROUGH',
      'TOKEN_TTL',
      'PWD',
      'SESSION_TIMEOUT',
      'COOKIE_DOMAIN',
      'AUTH_ENABLED',
      'SALT_ROUNDS',
      'WEB_CONCURRENCY',
      'CURL',
      'URLS',
      'url',
      'url_prefix',
      'web_url',
      'git_url',
      'callbackUrl',
      'baseURL',
      'max_tokens',
      'status_code',
      'request_id'
    ];
    const sensitive = [
      'DATABASE_URL',
      'REDIS_URI',
      'SECRET_KEY_BASE',
      'DB_PASSWORD',
      'DB_PASS',
      'DB_PWD',
      'STRIPE_API_KEY',
      'FAKE_API_TOKEN',
      'GITHUB_TOKEN_V2',
      'AWS_SECRET_ACCESS_KEY',
      'BASIC_AUTH',
      'SENTRY_DSN',
      'HASH_SALT',
      'ADMIN_SESSION',
      'AUTH_COOKIE',
      'SSH_PRIVATE_KEY',
      'GPG_PASSPHRASE',
      'GOOGLE_CREDENTIALS',
      'TOKEN2',
      'SECRET1',
      'ADMIN_PASSWORD2',
      'DATABASE_URL_2',
      'AWSKey',
      'APIKey',
      'apiKey',
      'accessToken',
      'client_secret',
      'x-api-key',
      'PGPASSWORD',
      'MYSQLPASSWORD',
      'AUTHTOKEN',
      'accesstoken',
      'clientsecret',
      'secretkey',
      'privatekey',
      'sessiontoken',
      'connection_string',
      'SESSION_ID',
      'DEFAULT_URL',
      'HEROKU_POSTGRESQL_RED_URL',
      'REDIS_URI_2',
      'SLACK_WEBHOOK_URL',
      'databaseUrl',
      'redis_url'
    ];

    for (const name of benign) {
      it(`leaves ${name} alone`, () => {
        expect(isSensitiveName(name)).to.equal(false);
        expect(redactText(`${name}=some-value`).text).to.equal(`${name}=some-value`);
      });
    }

    for (const name of sensitive) {
      it(`redacts ${name}`, () => {
        expect(isSensitiveName(name)).to.equal(true);
        expect(redactText(`${name}=some-value`).text).to.equal(`${name}=${REDACTED}`);
      });
    }
  });

  describe('size', () => {
    it('drops the text past the cap instead of returning it unscanned', () => {
      const text = `${'a'.repeat(100)}${GITHUB}`;
      const { text: out, count } = redactText(text, 100);
      expect(out).to.not.include(GITHUB);
      expect(out).to.include('Output truncated');
      expect(out).to.include('40 more characters');
      expect(count).to.equal(0);
    });

    it('does not keep part of a credential that crosses the cap, and never cuts the marker in two', () => {
      const { text: out, count } = redactText(`${'a'.repeat(90)} ${GITHUB} tail`, 100);
      expect(out).to.not.include(GITHUB.slice(0, 8));
      expect(out.startsWith(`${'a'.repeat(90)} \n[Output truncated:`)).to.equal(true);
      expect(count).to.equal(1);
    });

    it('redacts a quoted value that crosses the cap whole', () => {
      expect(redactText(`xx TOKEN="${'a'.repeat(20_000)}" ok`, 100)).to.deep.equal({
        text: `xx TOKEN="${REDACTED}" ok`,
        count: 1
      });
    });

    it('says how much was left out', () => {
      expect(redactText('a'.repeat(120), 100).text).to.equal(
        `${'a'.repeat(100)}\n[Output truncated: 20 more characters were not shown because the output was too large to scan for credentials.]`
      );
    });

    it('takes any number as the cap', () => {
      const text = `abcdefghij ${GITHUB}`;
      expect(redactText(text, Number.NaN).text).to.equal(`abcdefghij ${REDACTED}`);
      expect(redactText(text, Infinity).text).to.equal(`abcdefghij ${REDACTED}`);
      expect(redactText(text, 5.5).text).to.match(/^abcde\n\[Output truncated/);
      expect(redactText(text, -1).text).to.match(/^\n\[Output truncated/);
    });

    it('scans a 5 MB log within a few seconds', function () {
      this.timeout(30_000);
      const line = (i: number): string =>
        i % 500 === 0
          ? `2026-12-11T10:00:00.000000+00:00 app[web.1]: Authorization: Bearer fakeAccessToken${i}0123\n`
          : `2026-12-11T10:00:00.000000+00:00 app[web.1]: GET /items/${i} 200 3ms request_id=3f1c2b5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f\n`;
      const parts: string[] = [];
      let size = 0;
      for (let i = 0; size < 5 * 1024 * 1024; i++) {
        const l = line(i);
        parts.push(l);
        size += l.length;
      }

      const big = parts.join('');
      const started = Date.now();
      const { text, count } = redactText(big);
      const elapsed = Date.now() - started;
      expect(count).to.be.greaterThan(50);
      expect(text).to.not.include('fakeAccessToken500');
      expect(elapsed).to.be.lessThan(10_000);
    });

    it('scans 5 MB of patterns that invite backtracking within a few seconds', function () {
      this.timeout(30_000);
      const adversarial = [
        `${'a:'.repeat(1000)}\n`,
        `${'://'.repeat(1000)}\n`,
        `${'Bearer '.repeat(500)}\n`,
        `${'x'.repeat(5000)}@\n`,
        `${' '.repeat(5000)}=\n`,
        `${'AB_'.repeat(2000)}\n`,
        `${'?code'.repeat(1000)}\n`,
        `${'a='.repeat(2000)}\n`,
        `${'-'.repeat(5000)}=x\n`,
        `${'a.'.repeat(3000)}=\n`,
        `password=${'"'.repeat(3000)}\n`,
        `${'token'.repeat(1000)}=${'v'.repeat(5000)}\n`
      ];
      let big = '';
      while (big.length < 5 * 1024 * 1024) big += adversarial.join('');
      const started = Date.now();
      redactText(big);
      expect(Date.now() - started).to.be.lessThan(20_000);
    });

    it('scans a 5 MB logfmt log within a few seconds', function () {
      this.timeout(30_000);
      const line =
        'at=info method=GET path="/items" host=example.com request_id=abc fwd="1.2.3.4" dyno=web.1 connect=1ms service=5ms status=200 bytes=512 password=hunter2hunter2\n';
      const big = line.repeat(Math.ceil((5 * 1024 * 1024) / line.length));
      const started = Date.now();
      const { text } = redactText(big);
      expect(text).to.not.include('hunter2hunter2');
      expect(text).to.include('status=200');
      expect(Date.now() - started).to.be.lessThan(10_000);
    });

    it('has a cap that covers the 5 MB case', () => {
      expect(MAX_SCAN_CHARS).to.be.greaterThan(5 * 1024 * 1024);
    });
  });
});

describe('redactValue', () => {
  it('redacts every string, at any depth, and leaves the other values alone', () => {
    const input = {
      success: true,
      message: `token ${GITHUB}`,
      data: { output: `Authorization: ${BEARER}`, exitCode: 0, list: [`x ${AWS}`, 7, null] },
      content: [{ type: 'text', text: 'fine' }]
    };
    const { value, count } = redactValue(input);
    expect(JSON.stringify(value)).to.not.include(GITHUB).and.to.not.include(AWS).and.to.not.include('fakeAccessToken');
    expect(value.data.exitCode).to.equal(0);
    expect(value.success).to.equal(true);
    expect(value.data.list[1]).to.equal(7);
    expect(value.content[0].text).to.equal('fine');
    expect(count).to.equal(3);
  });

  it('does not modify its input', () => {
    const input = { text: GITHUB };
    redactValue(input);
    expect(input.text).to.equal(GITHUB);
  });

  it('shares one scan budget across the strings of a value', () => {
    const { value } = redactValue({ a: 'x'.repeat(60), b: `${'y'.repeat(300)}${GITHUB}` }, { remaining: 70 });
    expect(JSON.stringify(value)).to.not.include(GITHUB);
    expect(value.b).to.include('Output truncated');
  });

  it('spends the budget on each string it scans', () => {
    const { value } = redactValue({ a: 'x'.repeat(900), b: 'y'.repeat(500) }, { remaining: 1000 });
    expect(value.a).to.equal('x'.repeat(900));
    expect(value.b).to.match(/^y{256}\n\[Output truncated/);
  });

  it('does not spend the budget on a string it has already scanned', () => {
    const repeated = 'z'.repeat(400);
    const input = {
      a: repeated,
      b: repeated,
      c: repeated,
      d: 'w'.repeat(500)
    };
    const { value } = redactValue(input, { remaining: 1200 });
    expect(value.d).to.equal('w'.repeat(500));
  });

  it('scans strings of up to 256 characters past the budget, and replaces longer ones without scanning them', () => {
    const { value } = redactValue(
      { a: 'x'.repeat(5000), b: `${'y'.repeat(215)} ${GITHUB}`, c: `${GITHUB}${'v'.repeat(257)}` },
      { remaining: 10 }
    );
    expect(value.a).to.match(/^x{256}\n\[Output truncated/);
    expect(value.b).to.equal(`${'y'.repeat(215)} ${REDACTED}`);
    expect(value.c).to.equal(
      `\n[Output truncated: ${GITHUB.length + 257} more characters were not shown because the output was too large to scan for credentials.]`
    );
  });

  it('does not scan past the cut of each long string once the budget is spent', () => {
    const items = Array.from({ length: 2000 }, (_, i) => String(i).padEnd(20_000, 'z'));
    const start = performance.now();
    const { value } = redactValue({ first: 'x'.repeat(300), items }, { remaining: 100 });
    expect(performance.now() - start).to.be.below(400);
    expect(value.first).to.match(/^x{256}\n\[Output truncated/);
    expect(value.items.every((item) => item.startsWith('\n[Output truncated: 20000 more'))).to.equal(true);
  });

  it('takes an unlimited budget', () => {
    expect(redactValue({ a: GITHUB }, { remaining: Infinity }).value).to.deep.equal({ a: REDACTED });
  });

  it('scans short strings in full even past the budget, so fields such as type survive', () => {
    const { value } = redactValue({ a: 'x'.repeat(100), type: 'text', b: GITHUB }, { remaining: 10 });
    expect(value.type).to.equal('text');
    expect(value.b).to.equal(REDACTED);
  });

  it('counts a string that appears more than once only once', () => {
    const output = `Deploy log ${GITHUB}`;
    const budget = { remaining: MAX_SCAN_CHARS };
    const first = redactValue({ content: [{ type: 'text', text: output }] }, budget);
    const second = redactValue({ message: output, data: { output, other: `x ${AWS}` } }, budget);
    expect(first.count + second.count).to.equal(2);
    expect(second.value.message).to.equal(first.value.content[0].text);
  });

  it('walks 32 levels of nesting and drops the next', () => {
    const wrap = (levels: number): unknown => {
      let nested: unknown = GITHUB;
      for (let i = 0; i < levels; i++) nested = { nested };
      return nested;
    };

    const kept = JSON.stringify(redactValue(wrap(32)).value);
    expect(kept).to.include(REDACTED).and.not.include('Omitted');
    const dropped = JSON.stringify(redactValue(wrap(33)).value);
    expect(dropped).to.include('[Omitted: nested too deeply]').and.not.include(GITHUB);
  });

  it('drops structures nested too deeply', () => {
    let nested: unknown = GITHUB;
    for (let i = 0; i < 100; i++) nested = { nested };
    expect(JSON.stringify(redactValue(nested).value)).to.not.include(GITHUB);
  });
});

describe('mapStrings', () => {
  it('maps strings and nothing else', () => {
    expect(mapStrings({ a: 'x', b: [1, 'y', { c: true }] }, (s) => s.toUpperCase())).to.deep.equal({
      a: 'X',
      b: [1, 'Y', { c: true }]
    });
  });
});

describe('redactError', () => {
  it('redacts the message of an Error', () => {
    expect(redactError(new Error(`failed with ${GITHUB}`))).to.not.include(GITHUB);
  });

  it('redacts a thrown string', () => {
    expect(redactError(`failed with ${GITHUB}`)).to.not.include(GITHUB);
  });
});
