// Cloudflare Worker — intermediário para gravar atletas no repositório.
// O token do GitHub fica só aqui (secret), nunca na página pública.
//
// Variáveis do Worker (Settings → Variables and Secrets):
//   GH_TOKEN    (Secret)  token fine-grained com "Contents: Read and write" só no repo
//   GH_REPO     (Text)    fredsoaresr/rifa
//   DATA_URL    (Text)    https://fredsoaresr.github.io/rifa/data.json
//   ALLOWED_ORIGIN (Text, opcional) https://fredsoaresr.github.io
//
// Rotas:
//   GET  /atletas   → { assignments: { "001": "Nome do Atleta", ... }, updatedAt }
//   (agendado) a cada 15 min dispara o workflow que sincroniza as vendas da Riffas
//   POST /atribuir  { numbers: ["001","002"], athlete: "Nome" }  (número que já tem atleta é recusado)

const FILE = 'data/atletas.json';
const BRANCH = 'main';
const MAX_NAME = 60;
const MAX_NUMBERS = 200;

const b64encode = s => { const b = new TextEncoder().encode(s); let x = ''; b.forEach(c => x += String.fromCharCode(c)); return btoa(x); };
const b64decode = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}
const json = (data, env, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(env) } });

async function gh(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${env.GH_REPO}/contents/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'rifa-atletas-worker',
      ...(init.headers || {}),
    },
  });
}

async function load(env) {
  const r = await gh(env, `${FILE}?ref=${BRANCH}`);
  if (r.status === 404) return { data: { assignments: {} }, sha: null };
  if (!r.ok) throw new Error(`GitHub ${r.status} ao ler ${FILE}`);
  const j = await r.json();
  return { data: JSON.parse(b64decode(j.content)), sha: j.sha };
}

async function soldNumbers(env) {
  const r = await fetch(`${env.DATA_URL}?t=${Date.now()}`, { cf: { cacheTtl: 30 } });
  if (!r.ok) throw new Error('Não foi possível ler os números vendidos');
  const d = await r.json();
  return new Set(d.buyers.flatMap(b => b.numbers.map(String)));
}

// Lista oficial de atletas, publicada ao lado do data.json
async function roster(env) {
  const r = await fetch(`${new URL('lista.json', env.DATA_URL)}?t=${Date.now()}`, { cf: { cacheTtl: 30 } });
  if (!r.ok) throw new Error('Não foi possível ler a lista de atletas');
  return new Set((await r.json()).athletes);
}

const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

async function assign(req, env) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'JSON inválido' }, env, 400); }
  const athlete = cleanName(body.athlete);
  const numbers = [...new Set((Array.isArray(body.numbers) ? body.numbers : []).map(String))];
  if (!numbers.length) return json({ error: 'Selecione ao menos um número' }, env, 400);
  if (numbers.length > MAX_NUMBERS) return json({ error: `Máximo de ${MAX_NUMBERS} números por vez` }, env, 400);

  if (!athlete) return json({ error: 'Selecione o atleta' }, env, 400);
  if (!(await roster(env)).has(athlete)) return json({ error: 'Atleta não está na lista' }, env, 400);

  const sold = await soldNumbers(env);
  const notSold = numbers.filter(n => !sold.has(n));
  if (notSold.length) return json({ error: `Números não vendidos: ${notSold.slice(0, 10).join(', ')}` }, env, 400);

  // Lê-modifica-grava; se outra pessoa salvou ao mesmo tempo (conflito de sha), tenta de novo
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, sha } = await load(env);
    const a = data.assignments || {};
    const taken = numbers.filter(n => a[n]);
    if (taken.length) return json({ error: `Já têm atleta: ${taken.slice(0, 10).map(n => `${n} (${a[n]})`).join(', ')}` }, env, 409);
    numbers.forEach(n => { a[n] = athlete; });
    const sorted = Object.fromEntries(Object.entries(a).sort(([x], [y]) => Number(x) - Number(y) || x.localeCompare(y)));
    const out = { updatedAt: new Date().toISOString(), assignments: sorted };
    const msg = `Atleta ${athlete}: ${numbers.length} número(s) (${numbers.slice(0, 5).join(', ')}${numbers.length > 5 ? '…' : ''})`;
    const r = await gh(env, FILE, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg, content: b64encode(JSON.stringify(out, null, 1) + '\n'), branch: BRANCH, ...(sha ? { sha } : {}) }),
    });
    if (r.ok) return json(out, env);
    if (r.status !== 409 && r.status !== 422) throw new Error(`GitHub ${r.status} ao gravar`);
    await new Promise(res => setTimeout(res, 300 * (attempt + 1)));
  }
  return json({ error: 'Muitas alterações ao mesmo tempo, tente de novo' }, env, 409);
}

// Cron Trigger (*/15 * * * *): repository_dispatch usa a mesma permissão Contents do token
async function syncSales(env) {
  const r = await fetch(`https://api.github.com/repos/${env.GH_REPO}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'rifa-atletas-worker',
    },
    body: JSON.stringify({ event_type: 'sincronizar' }),
  });
  if (!r.ok) throw new Error(`GitHub ${r.status} ao disparar a sincronização`);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(syncSales(env));
  },
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const { pathname } = new URL(req.url);
    try {
      if (req.method === 'GET' && pathname === '/atletas') return json((await load(env)).data, env);
      if (req.method === 'POST' && pathname === '/atribuir') return await assign(req, env);
      return json({ error: 'Rota não encontrada' }, env, 404);
    } catch (e) {
      return json({ error: e.message }, env, 500);
    }
  },
};
