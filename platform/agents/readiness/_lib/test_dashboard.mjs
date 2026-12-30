import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
const scriptOpen = '<script>';
const scriptClose = '</script>';
const scriptStart = html.indexOf(scriptOpen);
assert.ok(scriptStart >= 0, 'dashboard script opening tag must be present');
const bodyStart = scriptStart + scriptOpen.length;
const bodyEnd = html.indexOf(scriptClose, bodyStart);
assert.ok(bodyEnd > bodyStart, 'dashboard script closing tag must be present');
const script = html.slice(bodyStart, bodyEnd);

function element(tagName) {
  let text = '';
  const node = {
    tagName,
    className: '',
    value: '',
    children: [],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...children) {
      this.children = children;
    },
  };
  Object.defineProperty(node, 'textContent', {
    get() {
      return text + this.children.map((child) => child.textContent).join('');
    },
    set(value) {
      text = String(value);
      this.children = [];
    },
  });
  Object.defineProperty(node, 'innerHTML', {
    set() {
      throw new Error('Untrusted dashboard data must not enter innerHTML');
    },
  });
  return node;
}

const revision = 'a'.repeat(40);
async function render({ receipt, unavailable = false, files = null, agent = 'readiness-reliability' }) {
  const dataset = element('input');
  dataset.value = 'SZLHOLDINGS/readiness-runs';
  const rows = element('tbody');
  const status = element('span');
  const nodes = { dataset, rows, status };
  const downloads = [];
  const document = {
    getElementById(id) {
      return nodes[id];
    },
    createElement: element,
  };
  const fetch = async (url) => {
    if (url.endsWith('?expand=siblings&expand=sha')) {
      if (unavailable) return { ok: false };
      const latest = 'receipts/' + agent + '/2026-11-02/2026-11-02T01-00-01Z.json';
      return {
        ok: true,
        json: async () => ({
          sha: revision,
          siblings: (files ?? (receipt ? [{ path: latest }] : [])).map(({ path }) => ({ rfilename: path })),
        }),
      };
    }
    if (url.includes('/resolve/' + revision + '/')) {
      downloads.push(url);
      return { ok: true, json: async () => receipt };
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };
  const atob = (value) => Buffer.from(value, 'base64').toString('binary');
  await vm.runInNewContext(script, { document, fetch, atob, TextDecoder });
  return { rows, status, downloads };
}

function envelope(body, signed = true) {
  return { signed, payload: Buffer.from(JSON.stringify({ agent: 'readiness-reliability', ...body })).toString('base64') };
}

test('self-claimed signed GREEN is unverified and malicious timestamp stays text', async () => {
  const timestamp = '<img src=x onerror="alert(1)">';
  const receipt = envelope({
    emitted_at_utc: timestamp,
    payload: { flagships: [{ verdict: 'GREEN' }] },
  });
  const { rows, status } = await render({ receipt });
  const cells = rows.children[0].children;
  assert.equal(cells[1].textContent, 'UNVERIFIED');
  assert.equal(cells[2].textContent, '1 claimed');
  assert.equal(cells[3].textContent, `claimed ${timestamp}`);
  assert.equal(cells[3].children[0].children.length, 0);
  assert.equal(cells[4].textContent, 'claimed signed · unverified');
  assert.match(status.textContent, /signer unverified/);
});

test('unsigned receipt cannot display its claimed GREEN verdict', async () => {
  const { rows } = await render({
    receipt: envelope(
      {
        payload: { flagships: [{ verdict: 'GREEN' }] },
      },
      false,
    ),
  });
  assert.equal(rows.children[0].children[1].textContent, 'UNVERIFIED');
  assert.equal(rows.children[0].children[4].textContent, 'unsigned');
});

test('Hub fetch failure is not presented as no receipts', async () => {
  const { rows, status } = await render({ unavailable: true });
  assert.equal(rows.children.length, 8);
  assert.ok(rows.children.every((row) => row.children[1].textContent === 'FETCH-ERROR'));
  assert.match(status.textContent, /8 fetch error/);
});

test('receipt reader accepts legacy and digest filenames without changing time order', async () => {
  const prefix = 'receipts/readiness-reliability/2026-11-02/';
  const legacy = `${prefix}2026-11-02T01-00-00Z.json`;
  const suffixed = `${prefix}2026-11-02T01-00-01Z-${'a'.repeat(64)}.json`;
  const laterLegacy = `${prefix}2026-11-02T01-00-02Z.json`;
  for (const [paths, expected] of [
    [[legacy], legacy],
    [[suffixed, legacy], suffixed],
    [[laterLegacy, suffixed, legacy], laterLegacy],
  ]) {
    const { downloads, rows } = await render({
      receipt: envelope({ payload: {} }),
      files: paths.map((path) => ({ type: 'file', path })),
    });
    assert.deepEqual(downloads, [
      `https://huggingface.co/datasets/SZLHOLDINGS/readiness-runs/resolve/${revision}/${expected}`,
    ]);
    assert.equal(rows.children[0].children[1].textContent, 'UNVERIFIED');
  }
});

async function drCells(flagships) {
  const agent = 'readiness-dr';
  const receipt = envelope({ agent, payload: { flagships } });
  const { rows } = await render({ receipt, agent });
  const cells = rows.children.find((r) => r.children[0].textContent === agent).children;
  assert.equal(cells[1].textContent, 'UNVERIFIED');
  return cells[2].textContent;
}

test('DR distinguishes missing, skipped, malformed and duplicated claims', async () => {
  const skipped = Array.from({ length: 5 }, (_, i) => ({ flagship: String(i), verdict: 'SKIPPED' }));
  assert.equal(await drCells(skipped), '0/5 SQLite checks passed · 5 skipped · 0 failed · 0 archive readbacks');
  assert.equal(await drCells([]), 'No DR targets');
  for (const rows of [null, [null], [{}], [skipped[0], skipped[0]]]) {
    assert.equal(await drCells(rows), 'Invalid DR report');
  }
});

test('DR distinguishes SQLite success from archive readback and ignores supplied text', async () => {
  const row = {
    flagship: 'a', verdict: 'GREEN', reason: '<untrusted>',
    restore_proof: { restored: true, rows: 2, verified_rows: 2 },
    upload: { uploaded: true, verified: true },
  };
  const mixed = [
    row, { ...row, flagship: 'b', verdict: 'RED', upload: { uploaded: false } },
    { ...row, flagship: 'c', upload: { uploaded: true } },
    { ...row, flagship: 'd', restore_proof: { restored: true, rows: true, verified_rows: true } },
  ];
  assert.equal(await drCells(mixed), '3/4 SQLite checks passed · 0 skipped · 2 failed · 1 archive readback');
});

test('one revision covers histories longer than a tree page and excludes other lanes', async () => {
  const prefix = 'receipts/readiness-reliability/2026-11-02/';
  const files = Array.from({ length: 1200 }, () => ({ path: prefix + '2026-11-02T01-00-00Z.json' }));
  const path = prefix + '2026-11-02T02-00-00Z.json';
  files.push({ path }, { path: prefix + 'latest.json' });
  const { downloads, rows } = await render({ files, receipt: envelope({ agent: 'readiness-dr' }) });
  assert.deepEqual(downloads, ['https://huggingface.co/datasets/SZLHOLDINGS/readiness-runs/resolve/' + revision + '/' + path]);
  assert.equal(rows.children[0].children[1].textContent, 'FETCH-ERROR');
});
