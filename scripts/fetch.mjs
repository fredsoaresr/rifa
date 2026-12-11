// Busca os pedidos da rifa na API da Riffas e gera site/data.json
// contendo APENAS nome do comprador + números (sem e-mail/telefone).
//
// Variáveis de ambiente:
//   RIFFAS_TOKEN  (obrigatória) token do produtor (secret do GitHub)
//   RAFFLE_ID     (obrigatória) id da rifa, ex: 01a217ba-9e0f-7345-b87d-de5aca87a19b
//   RAFFLE_TITLE  (opcional)    título exibido na página
//   PAID_STATUSES (opcional)    status considerados pagos, separados por vírgula
//   DEBUG=1       (opcional)    mostra a estrutura do 1º pedido no log

import { writeFile, mkdir } from 'node:fs/promises';

const API = process.env.RIFFAS_API || 'https://api.riffas.com.br/api/v1';
const TOKEN = process.env.RIFFAS_TOKEN;
const RAFFLE_ID = process.env.RAFFLE_ID;
const TITLE = process.env.RAFFLE_TITLE || '';
const PAID = (process.env.PAID_STATUSES || 'paid,approved,confirmed,completed,sold')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

if (!TOKEN || !RAFFLE_ID) {
  console.error('Defina RIFFAS_TOKEN e RAFFLE_ID.');
  process.exit(1);
}

async function getPage(page) {
  const url = `${API}/raffles/${RAFFLE_ID}/orders?per_page=100&page=${page}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json' },
  });
  if (res.status === 401) throw new Error('401 — token inválido ou expirado. Atualize o secret RIFFAS_TOKEN.');
  if (!res.ok) throw new Error(`Erro ${res.status} ao buscar página ${page}`);
  return res.json();
}

const pick = (o, ...keys) => { for (const k of keys) if (o?.[k] != null) return o[k]; };

function lastPageOf(json) {
  const m = json.meta || json.pagination || json;
  return Number(pick(m, 'lastPage', 'last_page', 'totalPages', 'total_pages')) || 1;
}

function itemsOf(json) {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json.data)) return json.data;
  if (Array.isArray(json.data?.data)) return json.data.data;
  if (Array.isArray(json.orders)) return json.orders;
  return [];
}

function nameOf(o) {
  return String(
    pick(o, 'participantName', 'participant_name', 'buyerName', 'buyer_name', 'customerName', 'customer_name', 'name') ??
    pick(o.participant || o.buyer || o.customer || {}, 'name') ?? ''
  ).trim().replace(/\s+/g, ' ');
}

function numbersOf(o) {
  const raw = pick(o, 'tickets', 'numbers', 'ticketNumbers', 'ticket_numbers', 'quotas') || [];
  return raw.map(t => {
    const v = typeof t === 'object' ? pick(t, 'identifier', 'number', 'ticketNumber', 'ticket_number', 'value') : t;
    return v == null ? null : String(v);
  }).filter(Boolean);
}

function isPaid(o) {
  const s = String(pick(o, 'status', 'paymentStatus', 'payment_status') ?? '').toLowerCase();
  return !s || PAID.includes(s);
}

const first = await getPage(1);
const last = lastPageOf(first);
const orders = [...itemsOf(first)];
for (let p = 2; p <= last; p++) orders.push(...itemsOf(await getPage(p)));

if (process.env.DEBUG) {
  const o = orders[0] || {};
  console.log('Chaves do 1º pedido:', Object.keys(o));
  console.log('Status encontrados:', [...new Set(orders.map(x => x.status))]);
}

// Agrupa por nome (case/acento-insensível), unindo números de vários pedidos
const key = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const map = new Map();
let skipped = 0;
for (const o of orders) {
  if (!isPaid(o)) { skipped++; continue; }
  const name = nameOf(o);
  const nums = numbersOf(o);
  if (!name || !nums.length) continue;
  const k = key(name);
  if (!map.has(k)) map.set(k, { name, numbers: new Set() });
  nums.forEach(n => map.get(k).numbers.add(n));
}

const buyers = [...map.values()]
  .map(b => ({ name: b.name, numbers: [...b.numbers].sort((a, c) => Number(a) - Number(c) || a.localeCompare(c)) }))
  .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

await mkdir('site', { recursive: true });
await writeFile('site/data.json', JSON.stringify({
  title: TITLE,
  updatedAt: new Date().toISOString(),
  buyers,
}));

console.log(`${orders.length} pedidos lidos (${skipped} não pagos ignorados) → ${buyers.length} compradores.`);
if (!buyers.length) console.log('Nenhum comprador encontrado — rode com DEBUG=1 para ver a estrutura dos pedidos.');
