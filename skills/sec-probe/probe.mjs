#!/usr/bin/env node
// sec-probe: safe, read-only checks against YOUR OWN local or staging deployment.
// Node 18+, no dependencies. Run `node probe.mjs --help`.
//
// Scope guard: the target must be a local development host (localhost, 127.0.0.1, [::1], *.localhost, *.test)
// or exactly match --allow-host, which must be a host the owner named. Anything else is refused before a single request.

const HELP = `Usage:
  node probe.mjs scan  --url <base> [--allow-host <host>] [--json]
  node probe.mjs rls   --url <base> [--allow-host <host>] --supabase-url <https://xyz.supabase.co> --key <anon or publishable key> [--tables a,b]
  node probe.mjs idor  --url <base> [--allow-host <host>] --path </api/thing/{id}> --id <owned by A> --token-a <A's token> --token-b <B's token>
  node probe.mjs rate  --url <base> [--allow-host <host>] --path </api/login> [--method POST] [--body '{"email":"t@example.test","password":"wrong"}'] [--count 25]
  node probe.mjs send  --url <base> [--allow-host <host>] --path </api/thing> [--method POST] [--body '{...}'] [--token <test token>] [--count 1-20]
  node probe.mjs --self-test

scan  headers, CORS, exposed files and source maps, secrets in the HTML and same-origin JavaScript
rls   reads one row from each table with only the public key (no user). Rows coming back = anyone can read that table
idor  fetches A's record with B's token. Data coming back = broken access control
rate  sends --count requests in a row and reports whether any were refused with 429
send  sends one request (or --count copies at the same moment, for race checks) and shows each status and the start of the body

Only use test accounts and test data. Never point this at a site you don't own.`;

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|::1|[a-z0-9-]+(\.[a-z0-9-]+)*\.(localhost|test))$/i;

export function inScope(target, allowHost) {
  let u;
  try { u = new URL(target); } catch { return [false, `not a valid URL: ${target}`]; }
  if (!/^https?:$/.test(u.protocol)) return [false, 'only http and https'];
  const host = u.hostname.toLowerCase();
  if (LOCAL.test(host)) return [true, 'local development host'];
  if (allowHost && host === String(allowHost).toLowerCase()) return [true, `matches --allow-host ${allowHost}`];
  return [false, `${host} is not local and doesn't match --allow-host. Only probe deployments you own, and pass --allow-host with the exact host the owner named.`];
}

// Patterns for keys that must never reach a browser. Publishable keys (Supabase anon/publishable, Stripe pk_, Firebase AIza) are meant to be public and are not listed.
export const SECRET_PATTERNS = [
  ['Supabase secret key', /sb_secret_[A-Za-z0-9_-]{20,}/g],
  ['Stripe secret key', /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}/g],
  ['Stripe webhook secret', /\bwhsec_[A-Za-z0-9]{20,}/g],
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI API key', /\bsk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}|\bsk-proj-[A-Za-z0-9_-]{40,}/g],
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['GitHub token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/g],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/g],
  ['SendGrid key', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g],
  ['Resend key', /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/g],
  ['Google service account key', /"private_key"\s*:\s*"-----BEGIN/g],
  ['Private key', /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/g],
];

// Supabase legacy keys are JWTs; the service_role one bypasses RLS.
export function jwtRoles(text) {
  const out = [];
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
    try {
      const p = JSON.parse(Buffer.from(m[0].split('.')[1], 'base64url').toString());
      if (p.role) out.push(p.role);
    } catch { /* not a JWT */ }
  }
  return out;
}

export function findSecrets(text) {
  const hits = [];
  for (const [name, re] of SECRET_PATTERNS) for (const m of text.matchAll(re)) hits.push([name, m[0].slice(0, 12) + '…']);
  for (const role of jwtRoles(text)) if (role === 'service_role') hits.push(['Supabase service_role JWT', 'eyJ…']);
  return hits;
}

const args = process.argv.slice(2);
const cmd = args[0];
const opt = k => { const i = args.indexOf('--' + k); return i > -1 ? args[i + 1] : undefined; };
const flag = k => args.includes('--' + k);
const results = [];
const report = (status, check, detail = '') => { results.push({ status, check, detail }); if (!flag('json')) console.log(`${status.padEnd(5)} ${check}${detail ? ' - ' + detail : ''}`); };
const get = (url, init = {}) => fetch(url, { redirect: 'manual', ...init, headers: { 'user-agent': 'sec-probe (owner-run test)', ...(init.headers || {}) } });

async function scan(base) {
  const root = await get(base);
  const html = await root.text();
  const h = root.headers, https = new URL(base).protocol === 'https:';
  const csp = h.get('content-security-policy');
  // only script-src matters for 'unsafe-inline'; inline styles are a common, accepted compromise
  const scriptSrc = csp && ((csp.match(/script-src([^;]*)/) || csp.match(/default-src([^;]*)/) || [])[1] || '');
  const weak = scriptSrc && /'unsafe-inline'|'unsafe-eval'|\s\*(\s|$)|\shttps:(\s|$)/.test(scriptSrc);
  report(!csp ? 'FAIL' : weak ? 'WARN' : 'PASS', 'Content-Security-Policy', !csp ? 'missing' : weak ? 'set, but script-src allows unsafe-inline, unsafe-eval or a wildcard' : 'set');
  if (h.get('content-security-policy-report-only') && !csp) report('WARN', 'CSP is report-only', 'not enforced yet');
  report(https ? (h.get('strict-transport-security') ? 'PASS' : 'FAIL') : 'SKIP', 'Strict-Transport-Security', https ? (h.get('strict-transport-security') || 'missing') : 'HTTP target; check on the HTTPS deployment');
  report(h.get('x-content-type-options') === 'nosniff' ? 'PASS' : 'FAIL', 'X-Content-Type-Options: nosniff');
  report(/frame-ancestors/.test(csp || '') || h.get('x-frame-options') ? 'PASS' : 'FAIL', 'Clickjacking protection', 'frame-ancestors in CSP or X-Frame-Options');
  report(h.get('referrer-policy') ? 'PASS' : 'WARN', 'Referrer-Policy', h.get('referrer-policy') || 'missing (browser default is strict-origin-when-cross-origin)');
  report(h.get('permissions-policy') ? 'PASS' : 'WARN', 'Permissions-Policy', h.get('permissions-policy') ? 'set' : 'missing');
  const leak = ['x-powered-by', 'server'].map(k => h.get(k) && `${k}: ${h.get(k)}`).filter(v => v && /\d/.test(v));
  report(leak.length ? 'WARN' : 'PASS', 'Server version not disclosed', leak.join(', '));

  // CORS: does the site hand its responses to any origin?
  const evil = 'https://cors-check.invalid';
  for (const p of ['/', '/api/', '/api/me', '/api/user']) {
    const r = await get(new URL(p, base), { headers: { origin: evil } }).catch(() => null);
    if (!r) continue;
    const acao = r.headers.get('access-control-allow-origin'), cred = r.headers.get('access-control-allow-credentials') === 'true';
    if (acao === evil && cred) { report('FAIL', `CORS reflects any origin with credentials on ${p}`, 'any site can read logged-in responses'); break; }
    if (acao === evil) { report('WARN', `CORS reflects any origin on ${p}`, 'fine for public data only'); break; }
    if (acao === '*' && p !== '/') { report('WARN', `CORS allows * on ${p}`, 'fine for public data only'); break; }
  }

  // Exposed files. SPAs answer every path with index.html, so compare against the home page.
  const looksLikeIndex = body => body.slice(0, 300) === html.slice(0, 300);
  const probes = [
    ['/.env', b => /^[A-Z_][A-Z0-9_]*=/m.test(b)], ['/.env.local', b => /^[A-Z_][A-Z0-9_]*=/m.test(b)], ['/.env.production', b => /^[A-Z_][A-Z0-9_]*=/m.test(b)],
    ['/.git/HEAD', b => b.startsWith('ref:')], ['/.git/config', b => b.includes('[core]')],
    ['/.vscode/settings.json', b => b.trim().startsWith('{')], ['/.DS_Store', b => b.includes('Bud1')],
    ['/package.json', b => b.includes('"dependencies"')], ['/vercel.json', b => b.trim().startsWith('{')], ['/netlify.toml', b => b.includes('[build]')],
    ['/supabase/config.toml', b => b.includes('project_id')], ['/phpinfo.php', b => b.includes('PHP Version')],
    ['/api/debug', b => b.length > 2], ['/api/test', b => b.length > 2], ['/debug', b => b.length > 2], ['/_debug', b => b.length > 2],
    ['/graphql', b => /__schema|graphql/i.test(b)], ['/swagger.json', b => b.includes('"paths"')], ['/openapi.json', b => b.includes('"paths"')],
  ];
  for (const [p, test] of probes) {
    const r = await get(new URL(p, base)).catch(() => null);
    if (!r || r.status !== 200) continue;
    const body = await r.text();
    if (looksLikeIndex(body) || !test(body)) continue;
    report(/env|git|config.toml/.test(p) ? 'FAIL' : 'WARN', `Reachable: ${p}`, `HTTP 200, ${body.length} bytes. Check it should be public`);
  }

  // Secrets and source maps in the page and its own scripts
  const srcs = [...html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map(m => new URL(m[1], base)).filter(u => u.origin === new URL(base).origin);
  let bundle = html;
  for (const u of srcs.slice(0, 40)) {
    const r = await get(u).catch(() => null); if (!r || !r.ok) continue;
    const js = await r.text(); bundle += '\n' + js;
    const mapRef = js.match(/\/\/# sourceMappingURL=(\S+)/);
    const mapUrl = new URL(mapRef ? mapRef[1] : u.pathname + '.map', u);
    if (!mapUrl.protocol.startsWith('data')) {
      const m = await get(mapUrl).catch(() => null);
      if (m && m.status === 200 && (await m.text()).includes('"sources"')) report('WARN', `Source map public: ${mapUrl.pathname}`, 'your original source code is readable');
    }
  }
  const hits = findSecrets(bundle);
  if (hits.length) for (const [name, preview] of hits) report('FAIL', `Secret in client code: ${name}`, `${preview} Rotate it, then move it server-side`);
  else report('PASS', 'No secret keys found in the HTML or same-origin JavaScript', `${srcs.length} scripts read`);
  const sb = bundle.match(/https:\/\/[a-z0-9]{20}\.supabase\.co/);
  if (sb) report('INFO', 'Supabase project found in client code', `${sb[0]}. Run the rls check with its public key`);
}

async function rls(supabaseUrl, key, tables) {
  const u = new URL(supabaseUrl);
  if (!/\.supabase\.co$/.test(u.hostname) && !LOCAL.test(u.hostname)) throw new Error('--supabase-url must be a supabase.co project or a local Supabase');
  const headers = { apikey: key, authorization: key.startsWith('eyJ') ? `Bearer ${key}` : undefined };
  if (!key.startsWith('eyJ')) delete headers.authorization;
  if (key.startsWith('eyJ') && jwtRoles(key).includes('service_role')) throw new Error('That is a service_role key. Use the public anon or publishable key; the point is to test what strangers can see.');
  if (key.startsWith('sb_secret_')) throw new Error('That is a secret key. Use the publishable key.');
  if (!tables.length) {
    const spec = await get(new URL('/rest/v1/', u), { headers }).then(r => r.ok ? r.json() : null).catch(() => null);
    tables = spec?.paths ? Object.keys(spec.paths).filter(p => p !== '/' && !p.startsWith('/rpc/')).map(p => p.slice(1)) : [];
    if (!tables.length) { report('INFO', 'Could not list tables with the public key', 'pass --tables with the table names from your migrations'); return; }
    report('WARN', 'Table list readable with the public key', `${tables.length} tables. Supabase lets you turn off schema exposure; see sec-database`);
  }
  for (const t of tables) {
    const r = await get(new URL(`/rest/v1/${encodeURIComponent(t)}?select=*&limit=1`, u), { headers }).catch(() => null);
    if (!r) continue;
    const body = await r.text();
    let rows = null; try { rows = JSON.parse(body); } catch { }
    if (r.status === 200 && Array.isArray(rows) && rows.length) report('FAIL', `Anyone can read ${t}`, `a row came back with no login. Fine only for public content; columns: ${Object.keys(rows[0]).slice(0, 8).join(', ')}`);
    else if (r.status === 200) report('PASS', `${t}: no rows for an anonymous caller`, 'RLS on, or the table is empty. Check it has rows before trusting this');
    else report('PASS', `${t}: refused (${r.status})`);
  }
}

async function idor(base, path, id, a, b) {
  const url = new URL(path.replace('{id}', encodeURIComponent(id)), base);
  const asA = await get(url, { headers: { authorization: `Bearer ${a}` } });
  const bodyA = await asA.text();
  if (asA.status !== 200) { report('INFO', `Owner request returned ${asA.status}`, 'check the path, id and token-a before reading the next result'); }
  const asB = await get(url, { headers: { authorization: `Bearer ${b}` } });
  const bodyB = await asB.text();
  if (asB.status === 200 && bodyB.length > 2 && bodyB === bodyA) report('FAIL', `User B can read user A's record at ${url.pathname}`, 'the route checks login but not ownership');
  else if (asB.status === 200 && bodyB.length > 2) report('WARN', `User B got 200 with different content at ${url.pathname}`, 'read the response to confirm it holds none of A\'s data');
  else report('PASS', `User B refused at ${url.pathname}`, `HTTP ${asB.status}`);
  const noAuth = await get(url);
  report(noAuth.status === 200 && (await noAuth.text()).length > 2 ? 'FAIL' : 'PASS', `No token at ${url.pathname}`, `HTTP ${noAuth.status}`);
}

async function rate(base, path, method, body, count) {
  if (count > 60) throw new Error('--count above 60 is a load test, not a check. Keep it small.');
  const url = new URL(path, base); const codes = {};
  for (let i = 0; i < count; i++) {
    const r = await get(url, { method, body, headers: body ? { 'content-type': 'application/json' } : {} }).catch(() => null);
    const c = r ? r.status : 'error'; codes[c] = (codes[c] || 0) + 1;
    if (c === 429) break;
  }
  report(codes[429] ? 'PASS' : 'FAIL', `Rate limit on ${method} ${url.pathname}`, Object.entries(codes).map(([k, v]) => `${v}× ${k}`).join(', ') + (codes[429] ? '' : ` - ${count} requests in a row were all accepted`));
}

// One request, or a few at once to show a race (a coupon redeemed twice). Light by design: 20 at most.
async function send(base, path, method, body, token, count) {
  if (!(count >= 1 && count <= 20)) throw new Error('--count must be 1 to 20. A race shows up with 10; more is a load test.');
  const url = new URL(path, base);
  const headers = { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const all = await Promise.all(Array.from({ length: count }, () => get(url, { method, body, headers }).then(async r => [r.status, (await r.text()).slice(0, 160)]).catch(e => ['error', e.message])));
  for (const [status, text] of all) report('INFO', `${method} ${url.pathname} -> ${status}`, findSecrets(text).length ? 'body held a key; not shown' : text.replace(/\s+/g, ' '));
}

function selfTest() {
  const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
  assert(inScope('http://localhost:5173', null)[0], 'localhost allowed');
  assert(inScope('http://127.0.0.1:3000', null)[0], '127.0.0.1 allowed');
  assert(inScope('http://myapp.test', null)[0], '.test allowed');
  assert(inScope('http://app.localhost:3000', null)[0], '.localhost allowed');
  assert(!inScope('https://example.com', null)[0], 'public host refused');
  assert(!inScope('https://localhost.evil.com', null)[0], 'lookalike refused');
  assert(!inScope('https://staging.example.com', 'example.com')[0], 'allow-host must match exactly');
  assert(inScope('https://staging.example.com', 'staging.example.com')[0], 'exact allow-host accepted');
  assert(!inScope('file:///etc/passwd', null)[0], 'non-http refused');
  const fake = 'const a="sk_live_' + 'a'.repeat(24) + '"; const b="sb_secret_' + 'b'.repeat(30) + '";';
  assert(findSecrets(fake).length === 2, 'finds Stripe and Supabase secrets');
  const jwt = r => 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: r, iss: 'supabase' })).toString('base64url') + '.' + 'c'.repeat(20);
  assert(findSecrets(jwt('service_role')).some(h => h[0].includes('service_role')), 'flags service_role JWT');
  assert(!findSecrets(jwt('anon')).length, 'anon JWT is not a secret');
  assert(!findSecrets('pk_live_' + 'a'.repeat(24)).length, 'publishable Stripe key is not a secret');
  console.log('self-test passed');
}

async function main() {
  if (!cmd || flag('help') || cmd === '--help') return console.log(HELP);
  if (cmd === '--self-test') return selfTest();
  const base = opt('url');
  const [ok, why] = inScope(base, opt('allow-host'));
  if (!ok) { console.error(`Refused: ${why}`); process.exit(2); }
  if (!flag('json')) console.log(`Target ${base} (${why})\n`);
  if (cmd === 'scan') await scan(base);
  else if (cmd === 'rls') await rls(opt('supabase-url'), opt('key'), (opt('tables') || '').split(',').filter(Boolean));
  else if (cmd === 'idor') await idor(base, opt('path'), opt('id'), opt('token-a'), opt('token-b'));
  else if (cmd === 'send') await send(base, opt('path'), (opt('method') || 'GET').toUpperCase(), opt('body'), opt('token'), Number(opt('count') || 1));
  else if (cmd === 'rate') await rate(base, opt('path'), (opt('method') || 'GET').toUpperCase(), opt('body'), Number(opt('count') || 25));
  else return console.log(HELP);
  if (flag('json')) console.log(JSON.stringify({ target: base, date: new Date().toISOString(), results }, null, 2));
}

main().catch(e => { console.error('Error:', e.message); process.exit(1); });
