/**
 * Teste de carga do Open Stream (k6, ADR 0030). Simula espectadores navegando no catálogo, buscando
 * e assistindo (início de reprodução e batimentos a cada 15 s).
 *
 *   pnpm load:test                      # 20 espectadores por 2 minutos contra http://localhost:4000
 *   LOAD_VUS=100 LOAD_DURATION=10m pnpm load:test
 *
 * Só para ambientes de teste: cria contas (confirmadas pelo Mailpit) e simula IPs diferentes com
 * X-Forwarded-For, o que exige a API com TRUST_PROXY=1. Nunca rode contra produção.
 */
import { check, fail, group, sleep } from 'k6';
import http from 'k6/http';
import { Trend } from 'k6/metrics';

const API = __ENV.API_URL || 'http://localhost:4000';
const MAILPIT = __ENV.MAILPIT_URL || 'http://localhost:8025';
const VUS = Number(__ENV.LOAD_VUS || 20);
const DURATION = __ENV.LOAD_DURATION || '2m';
const PASSWORD = 'carga de teste com senha longa';

const startup = new Trend('playback_start_ms', true);

export const options = {
  setupTimeout: '5m',
  scenarios: {
    navegar: {
      executor: 'ramping-vus',
      exec: 'browse',
      stages: [
        { duration: '20s', target: VUS },
        { duration: DURATION, target: VUS },
        { duration: '10s', target: 0 },
      ],
    },
    assistir: {
      executor: 'constant-vus',
      exec: 'watch',
      vus: Math.max(1, Math.floor(VUS / 4)),
      duration: DURATION,
      startTime: '20s',
    },
  },
  // Metas (docs/operations/load-testing.md): falhas abaixo de 1% e p95 por tipo de pedido.
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:home}': ['p(95)<400'],
    'http_req_duration{name:title}': ['p(95)<300'],
    'http_req_duration{name:search}': ['p(95)<400'],
    'http_req_duration{name:live}': ['p(95)<300'],
    'http_req_duration{name:heartbeat}': ['p(95)<200'],
    playback_start_ms: ['p(95)<600'],
  },
};

// Cada conta simula um cliente com IP próprio (documentação: 198.51.100.0/24 e 203.0.113.0/24).
// Endereços privados (10.x.y.z), com um bloco novo a cada execução: os limites de cadastro e login por
// IP valem uma hora e não podem travar uma segunda rodada.
const ipFor = (block, i) => `10.${block}.${Math.floor(i / 250)}.${(i % 250) + 1}`;

function json(method, url, body, headers) {
  return http.request(method, url, body === undefined ? null : JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', ...headers },
    tags: { name: 'setup' },
  });
}

function confirmEmail(email, ip) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = http.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, {
      tags: { name: 'setup' },
    });
    const message = (search.json('messages') || []).find(
      (m) => m.Subject === 'Confirme seu e-mail',
    );
    if (message) {
      const text = http
        .get(`${MAILPIT}/api/v1/message/${message.ID}`, { tags: { name: 'setup' } })
        .json('Text');
      const token = /#token=([\w-]+)/.exec(text)[1];
      const res = json('POST', `${API}/v1/auth/verify-email`, { token }, { 'X-Forwarded-For': ip });
      if (res.status !== 204) fail(`confirmação falhou: ${res.status}`);
      return;
    }
    sleep(0.5);
  }
  fail(`e-mail de confirmação para ${email} não chegou`);
}

export function setup() {
  const run = Date.now();
  const block = Math.floor(Math.random() * 250) + 1;
  const viewers = [];
  for (let i = 0; i < VUS; i++) {
    const ip = ipFor(block, i);
    const email = `carga-${run}-${i}@exemplo.org`;
    const reg = json(
      'POST',
      `${API}/v1/auth/register`,
      { email, password: PASSWORD, displayName: `Carga ${i}` },
      { 'X-Forwarded-For': ip },
    );
    if (reg.status >= 300) fail(`cadastro falhou: ${reg.status} ${reg.body}`);
    confirmEmail(email, ip);
    const login = json(
      'POST',
      `${API}/v1/auth/login`,
      { email, password: PASSWORD, platform: 'web', deviceName: 'k6', delivery: 'body' },
      { 'X-Forwarded-For': ip },
    );
    if (login.status !== 200) fail(`login falhou: ${login.status} ${login.body}`);
    const headers = { Authorization: `Bearer ${login.json('accessToken')}`, 'X-Forwarded-For': ip };
    const profileId = http
      .get(`${API}/v1/me/profiles`, { headers, tags: { name: 'setup' } })
      .json('0.id');
    json('POST', `${API}/v1/me/profiles/${profileId}/select`, {}, headers);
    viewers.push({ ip, token: login.json('accessToken') });
  }

  // Títulos para abrir e, se houver, um que toca no Open Stream (fileira "open-stream" da home).
  const home = http.get(`${API}/v1/catalog/home`, {
    headers: { Authorization: `Bearer ${viewers[0].token}`, 'X-Forwarded-For': viewers[0].ip },
    tags: { name: 'setup' },
  });
  const rows = home.json('rows') || [];
  const titles = rows.flatMap((r) => r.items.map((t) => t.id)).slice(0, 50);
  const playable = (rows.find((r) => r.key === 'open-stream') || { items: [] }).items.map(
    (t) => t.id,
  );
  if (!titles.length) fail('catálogo vazio: rode pnpm load:seed (ou a sincronização) antes');
  if (!playable.length)
    console.warn('Nenhum título tocável no Open Stream: o cenário "assistir" fica parado.');
  return { viewers, titles, playable };
}

function viewer(data) {
  const v = data.viewers[(__VU - 1) % data.viewers.length];
  return {
    headers: {
      Authorization: `Bearer ${v.token}`,
      'X-Forwarded-For': v.ip,
      'Content-Type': 'application/json',
    },
  };
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const WORDS = ['noite', 'jardim', 'amor', 'guerra', 'cidade', 'mar', 'história', 'música'];

export function browse(data) {
  const params = viewer(data);
  group('navegar', () => {
    const home = http.get(`${API}/v1/catalog/home`, { ...params, tags: { name: 'home' } });
    check(home, { 'home 200': (r) => r.status === 200 });
    sleep(1 + Math.random() * 2);
    const title = http.get(`${API}/v1/titles/${pick(data.titles)}`, {
      ...params,
      tags: { name: 'title' },
    });
    check(title, { 'título 200': (r) => r.status === 200 });
    sleep(1 + Math.random() * 2);
    const search = http.get(`${API}/v1/search?q=${encodeURIComponent(pick(WORDS))}`, {
      ...params,
      tags: { name: 'search' },
    });
    check(search, { 'busca 200': (r) => r.status === 200 });
    sleep(1 + Math.random() * 2);
    const live = http.get(`${API}/v1/live/channels`, { ...params, tags: { name: 'live' } });
    check(live, { 'ao vivo 200': (r) => r.status === 200 });
    sleep(2 + Math.random() * 3);
  });
}

export function watch(data) {
  if (!data.playable.length) {
    sleep(15);
    return;
  }
  const params = viewer(data);
  group('assistir', () => {
    const start = http.post(
      `${API}/v1/playback/sessions`,
      JSON.stringify({ titleId: pick(data.playable) }),
      { ...params, tags: { name: 'playback-start' } },
    );
    startup.add(start.timings.duration);
    if (!check(start, { 'reprodução iniciada': (r) => r.status === 200 })) {
      sleep(5);
      return;
    }
    const id = start.json('sessionId');
    // Um minuto assistindo: batimento a cada 15 s, como o player.
    for (let s = 15; s <= 60; s += 15) {
      sleep(15);
      const beat = http.post(
        `${API}/v1/playback/sessions/${id}/heartbeat`,
        JSON.stringify({ positionSeconds: s }),
        { ...params, tags: { name: 'heartbeat' } },
      );
      check(beat, { 'batimento 200': (r) => r.status === 200 });
    }
    http.post(`${API}/v1/playback/sessions/${id}/stop`, JSON.stringify({ positionSeconds: 60 }), {
      ...params,
      tags: { name: 'playback-stop' },
    });
  });
}
