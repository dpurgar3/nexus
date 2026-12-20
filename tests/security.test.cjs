const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

const scope = 'https://example.test/nexus/';
const worker = fs.readFileSync('sw.js', 'utf8');

function harness() {
  const handlers = {};
  const records = new Map();
  const removed = [];
  const requests = [];
  const state = {
    response: new Response('fresh shell'),
    offline: false,
  };
  const pageCache = {
    put: async (url, response) => records.set(url, response),
    delete: async url => records.delete(url),
  };
  const caches = {
    open: async () => pageCache,
    match: async (url, options) => {
      assert.equal(options.cacheName, 'nexus-shell:' + scope + ':1');
      return records.get(url);
    },
    keys: async () => ['other-site', 'nexus-v17', 'nexus-static-v18', 'nexus-shell:' + scope + ':0'],
    delete: async name => removed.push(name),
  };
  vm.runInNewContext(worker, {
    URL, Response, caches,
    self: {
      registration: { scope },
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (state.offline) throw new TypeError('offline');
      return state.response.clone();
    },
  });
  const request = (path, method = 'GET', headers = {}) => {
    let result;
    handlers.fetch({
      request: new Request(new URL(path, scope), { method, headers }),
      respondWith: promise => { result = promise; },
    });
    return result;
  };
  const lifecycle = name => {
    let result;
    handlers[name]({ waitUntil: promise => { result = promise; } });
    return result;
  };
  return { request, lifecycle, records, removed, requests, state };
}

test('service worker bypasses non-shell requests', () => {
  const { request } = harness();
  assert.equal(request('api/private'), undefined);
  assert.equal(request('index.html?token=sample'), undefined);
  assert.equal(request('index.html', 'POST'), undefined);
  assert.equal(request('index.html', 'GET', { Authorization: 'Bearer sample' }), undefined);
  assert.equal(request('index.html', 'GET', { Range: 'bytes=0-8' }), undefined);
  assert.equal(request('https://other.test/nexus/index.html'), undefined);
});

test('shell installs without credentials and falls back offline on desktop and both mobile routes', async () => {
  const { request, lifecycle, requests, state } = harness();
  await lifecycle('install');
  for (const { options } of requests) {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
  }
  state.offline = true;
  for (const path of ['index.html', 'mobil/', 'mobil2/index.html']) {
    assert.equal(await (await request(path)).text(), 'fresh shell');
  }
});

test('private or varying responses invalidate the cached copy and 404 stays a 404', async () => {
  const { request, lifecycle, records, state } = harness();
  for (const headers of [{ 'Cache-Control': 'private' }, { 'Cache-Control': 'no-store' }, { Vary: 'Cookie' }]) {
    await lifecycle('install');
    state.response = new Response('private response', { headers });
    assert.equal(await (await request('index.html')).text(), 'private response');
    assert.equal(records.has(scope + 'index.html'), false);
    state.response = new Response('fresh shell');
  }
  state.response = new Response('missing', { status: 404 });
  assert.equal((await request('index.html')).status, 404);
  assert.equal(records.has(scope + 'index.html'), false);
});

test('activation removes legacy caches and preserves unrelated caches', async () => {
  const { lifecycle, removed } = harness();
  await lifecycle('activate');
  assert.deepEqual(removed, ['nexus-v17', 'nexus-static-v18', 'nexus-shell:' + scope + ':0']);
});

for (const path of ['index.html', 'mobil/index.html', 'mobil2/index.html']) {
  test(path + ' parses all scripts and keeps supported Markdown and safe links', () => {
    const html = fs.readFileSync(path, 'utf8');
    assert.doesNotMatch(html, /__PROMET_DATA_EMBEDDED/);
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
    assert.ok(scripts.length);
    scripts.forEach(source => new vm.Script(source));
    const source = scripts.find(script => script.includes('function safeSourceUrl'));
    const functions = source.slice(source.indexOf('function esc('), source.indexOf('function renderConvs'));
    const { md, safeSourceUrl } = vm.runInNewContext(functions + '\n({ md, safeSourceUrl })', { URL });
    assert.match(md('**Podebljano** i `a < b`'), /<b>Podebljano<\/b> i <code>a &lt; b<\/code>/);
    assert.match(md('[Izvor](https://example.test/?a=1&b=2)'), /href="https:\/\/example\.test\/\?a=1&amp;b=2"/);
    assert.equal(safeSourceUrl('javascript:void(0)'), '');
    assert.equal(safeSourceUrl('data:text/plain,primjer'), '');
    assert.equal(safeSourceUrl('file:///C:/Documents/test.pdf'), 'file:///C:/Documents/test.pdf');
    if (path === 'index.html') assert.match(md('[Pokreni navigaciju do Novi Marof]'), /destination=Novi%20Marof/);
  });
}

for (const path of ['mobil/index.html', 'mobil2/index.html']) {
  test(path + ' starts without sales data and loads it through authenticated requests', async () => {
    const html = fs.readFileSync(path, 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
    const fixture = { dani: ['2026-01-01'], racuni: [], sati: [], placanja: [], konobari: [] };
    const storage = new Map();
    const calls = [];
    const context = vm.createContext({
      localStorage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
        removeItem: key => storage.delete(key),
      },
      fetch: async (url, options) => {
        calls.push({ url, options });
        return Response.json(url.includes('/auth/v1/') ? { access_token: 'fixture-token' } : [{ data: fixture }]);
      },
    });
    for (const script of scripts.filter(script => /global\.(PROMET_LOCAL|NEXUS_SB) =/.test(script))) {
      vm.runInContext(script, context);
    }
    const { PROMET_LOCAL, NEXUS_SB } = context;
    assert.equal(PROMET_LOCAL.ready(), false);
    await assert.rejects(NEXUS_SB.fetchData(), /Nisi prijavljen/);
    assert.equal(calls.length, 0);
    await NEXUS_SB.login('fixture@example.test', 'fixture-password');
    const { data } = await NEXUS_SB.fetchData();
    assert.equal(calls[1].options.headers.Authorization, 'Bearer fixture-token');
    assert.equal(calls[1].options.cache, 'no-store');
    PROMET_LOCAL.init(data);
    assert.equal(PROMET_LOCAL.meta().dana, 1);
  });
}
