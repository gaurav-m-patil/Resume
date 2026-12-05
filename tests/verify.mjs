import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8'
};

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL: ${name}\n    ${err.message}`);
    failed += 1;
  }
}

async function asyncTest(name, fn) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL: ${name}\n    ${err.message}`);
    failed += 1;
  }
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const safePath = path.normalize(reqPath === '/' ? '/index.html' : reqPath).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(ROOT_DIR, safePath);
      if (!fullPath.startsWith(ROOT_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function launchCdpBrowser(port) {
  const browserPath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!browserPath) throw new Error('No Chromium/Edge binary found for E2E tests');

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-chrome-'));
  const proc = spawn(browserPath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await resp.json();
      const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) {
        wsUrl = pageTarget.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!wsUrl) {
    proc.kill();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    throw new Error('Timed out waiting for Chrome DevTools WebSocket');
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const consoleErrors = [];
  const pageExceptions = [];

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageExceptions.push(msg.params.exceptionDetails.text);
    }
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) {
      throw new Error(`JS evaluation error: ${res.exceptionDetails.text}`);
    }
    return res.result.value;
  };

  const cleanup = () => {
    try { ws.close(); } catch {}
    try { proc.kill(); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  };

  return { send, evaluate, consoleErrors, pageExceptions, cleanup };
}

async function run() {
  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  const resumeHtml = fs.readFileSync(path.join(ROOT_DIR, 'resume.html'), 'utf8');
  const resumeData = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'resume-data.json'), 'utf8'));
  const pdfBuf = fs.readFileSync(path.join(ROOT_DIR, 'resume.pdf'));

  console.log('\n[1/3] Static Security & Code Quality Checks');
  test('CSP meta tag is configured with strict defaults', () => {
    assert.match(indexHtml, /<meta http-equiv="Content-Security-Policy" content="[^"]*default-src 'self'/);
    assert.match(indexHtml, /base-uri 'self'/);
    assert.match(indexHtml, /form-action 'self'/);
  });

  test('Referrer-Policy meta tag is present', () => {
    assert.match(indexHtml, /<meta name="referrer" content="strict-origin-when-cross-origin">/);
  });

  test('All target="_blank" links include rel="noopener noreferrer"', () => {
    const blankLinks = [...indexHtml.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)];
    assert.ok(blankLinks.length > 0, 'Expected at least one target="_blank" link');
    for (const match of blankLinks) {
      assert.match(match[0], /rel="noopener noreferrer"/, `Missing rel="noopener noreferrer" on ${match[0]}`);
    }
  });

  test('No external FontAwesome CDN, eval, document.write, or innerHTML +=', () => {
    assert.doesNotMatch(indexHtml, /cdnjs\.cloudflare\.com/i);
    assert.doesNotMatch(indexHtml, /\beval\s*\(/);
    assert.doesNotMatch(indexHtml, /document\.write\s*\(/);
    assert.doesNotMatch(indexHtml, /\.innerHTML\s*\+=/);
  });

  console.log('\n[2/3] Data-Sync & ATS Mandatory Skills Checks');
  const mandatoryTerms = [
    'Oracle SQL',
    'PL/SQL',
    'Packages',
    'Stored Procedures',
    'Functions',
    'Database Triggers',
    'Execution Plans',
    'EXPLAIN PLAN',
    'Indexing',
    'TKPROF',
    'AWR',
    'ADDM',
    'Control-M',
    'Database Debugging'
  ];

  test('All mandatory SQL/PLSQL keywords exist in index.html and resume.html', () => {
    for (const term of mandatoryTerms) {
      assert.ok(indexHtml.includes(term), `Missing "${term}" in index.html`);
      assert.ok(resumeHtml.includes(term), `Missing "${term}" in resume.html`);
    }
  });

  test('All resume-data.json experience roles appear in both index.html and resume.html', () => {
    for (const job of resumeData.experience) {
      assert.ok(indexHtml.includes(job.role), `Missing role "${job.role}" in index.html`);
      assert.ok(resumeHtml.includes(job.role), `Missing role "${job.role}" in resume.html`);
    }
  });

  test('resume.pdf exists, is non-empty, and is exactly 2 pages', () => {
    assert.ok(pdfBuf.length > 50_000, `Unexpected small PDF size: ${pdfBuf.length}`);
    const pageCount = (pdfBuf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    assert.equal(pageCount, 2, `Expected 2 pages, got ${pageCount}`);
  });

  console.log('\n[3/3] Headless Chrome E2E, Responsive & Accessibility Checks');
  const { server, baseUrl } = await startStaticServer();
  const cdpPort = 9229;
  const browser = await launchCdpBrowser(cdpPort);

  try {
    await browser.send('Page.navigate', { url: `${baseUrl}/index.html` });
    await new Promise((r) => setTimeout(r, 900));

    await asyncTest('Zero console errors, zero page exceptions, and zero CSP violations', async () => {
      const cspViolations = await browser.evaluate(`(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
          window.__cspViolations.push(e.violatedDirective + ':' + e.blockedURI);
        });
        return window.__cspViolations.length;
      })()`);
      assert.equal(browser.consoleErrors.length, 0, `Console errors: ${browser.consoleErrors.join('; ')}`);
      assert.equal(browser.pageExceptions.length, 0, `Page exceptions: ${browser.pageExceptions.join('; ')}`);
      assert.equal(cspViolations, 0);
    });

    await asyncTest('XSS payload in skill search is safely neutralized (no DOM injection)', async () => {
      const xssState = await browser.evaluate(`(() => {
        window.__xssTriggered = false;
        const search = document.getElementById('skill-search');
        search.value = '<img src=x onerror="window.__xssTriggered=true">';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        const injectedImgs = document.querySelectorAll('#skills-grid img').length;
        search.value = '';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        return { xssTriggered: window.__xssTriggered, injectedImgs };
      })()`);
      assert.equal(xssState.xssTriggered, false);
      assert.equal(xssState.injectedImgs, 0);
    });

    await asyncTest('Scroll timeline progress and active dots update on scroll', async () => {
      const timelineState = await browser.evaluate(`(async () => {
        const tl = document.getElementById('experience-timeline');
        tl.scrollIntoView({ behavior: 'instant', block: 'center' });
        window.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, 120));
        return {
          progressHeight: document.getElementById('timeline-progress').style.height,
          activeDots: document.querySelectorAll('.timeline-item.active-dot').length
        };
      })()`);
      assert.notEqual(timelineState.progressHeight, '0%');
      assert.ok(timelineState.activeDots >= 1);
    });

    await asyncTest('Copy contact chip triggers accessible toast notification', async () => {
      const toastText = await browser.evaluate(`(async () => {
        const chip = document.querySelector('.copy-chip');
        chip.click();
        await new Promise((r) => setTimeout(r, 100));
        return document.getElementById('toast').textContent;
      })()`);
      assert.ok(toastText.length > 0, 'Expected toast notification text');
    });

    await asyncTest('Semantic landmarks and accessibility attributes are present', async () => {
      const a11y = await browser.evaluate(`(() => ({
        hasNav: Boolean(document.querySelector('nav.top-nav')),
        hasMain: Boolean(document.querySelector('main#main-content')),
        hasFooter: Boolean(document.querySelector('footer')),
        hasSkipLink: Boolean(document.querySelector('a.skip-link')),
        h1Count: document.querySelectorAll('h1').length,
        svgsMissingAriaHidden: [...document.querySelectorAll('svg')].filter(s => s.getAttribute('aria-hidden') !== 'true').length
      }))()`);
      assert.equal(a11y.hasNav, true);
      assert.equal(a11y.hasMain, true);
      assert.equal(a11y.hasFooter, true);
      assert.equal(a11y.hasSkipLink, true);
      assert.equal(a11y.h1Count, 1);
      assert.equal(a11y.svgsMissingAriaHidden, 0);
    });

    for (const vp of [
      { name: 'Mobile (375x812)', width: 375, height: 812 },
      { name: 'Tablet (768x1024)', width: 768, height: 1024 },
      { name: 'Desktop (1280x800)', width: 1280, height: 800 }
    ]) {
      await asyncTest(`No horizontal overflow on ${vp.name}`, async () => {
        await browser.send('Emulation.setDeviceMetricsOverride', {
          width: vp.width,
          height: vp.height,
          deviceScaleFactor: 1,
          mobile: vp.width < 600
        });
        await new Promise((r) => setTimeout(r, 150));
        const overflow = await browser.evaluate(`document.documentElement.scrollWidth - window.innerWidth`);
        assert.ok(overflow <= 0, `Horizontal overflow of ${overflow}px on ${vp.name}`);
      });
    }

    await asyncTest('Interactive skill category filter and search work accurately', async () => {
      const result = await browser.evaluate(`(() => {
        const plsqlBtn = document.querySelector('.filter-btn[data-filter="plsql-dev"]');
        plsqlBtn.click();
        const visibleAfterCat = [...document.querySelectorAll('.skill-category:not(.is-hidden)')].length;

        const allBtn = document.querySelector('.filter-btn[data-filter="all"]');
        allBtn.click();
        const visibleAfterAll = [...document.querySelectorAll('.skill-category:not(.is-hidden)')].length;

        const search = document.getElementById('skill-search');
        search.value = 'Packages';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        const matchedTags = document.querySelectorAll('.tag.is-match').length;

        search.value = 'zzzznotfound';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        const emptyVisible = document.getElementById('empty-skills-msg').classList.contains('visible');

        search.value = '';
        search.dispatchEvent(new Event('input', { bubbles: true }));
        return { visibleAfterCat, visibleAfterAll, matchedTags, emptyVisible };
      })()`);
      assert.equal(result.visibleAfterCat, 1);
      assert.equal(result.visibleAfterAll, resumeData.skills.length);
      assert.ok(result.matchedTags >= 1);
      assert.equal(result.emptyVisible, true);
    });

    await asyncTest('Accessible Resume PDF Preview Modal opens and closes', async () => {
      const modalState = await browser.evaluate(`(() => {
        const modal = document.getElementById('pdf-modal');
        document.getElementById('hero-preview-btn').click();
        const opened = modal.open;
        const frameSrc = document.getElementById('pdf-frame').getAttribute('src');
        document.getElementById('close-modal-btn').click();
        const closed = !modal.open;
        return { opened, frameSrc, closed };
      })()`);
      assert.equal(modalState.opened, true);
      assert.equal(modalState.frameSrc, 'resume.pdf');
      assert.equal(modalState.closed, true);
    });

    await asyncTest('prefers-reduced-motion keeps all reveal sections immediately visible', async () => {
      await browser.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
      });
      await browser.send('Page.reload', { ignoreCache: true });
      await new Promise((r) => setTimeout(r, 400));
      const opacities = await browser.evaluate(`[...document.querySelectorAll('.reveal')].map(el => getComputedStyle(el).opacity)`);
      assert.ok(opacities.every((o) => o === '1'), `Expected all .reveal elements to have opacity 1, got ${JSON.stringify(opacities)}`);
    });
  } finally {
    browser.cleanup();
    server.close();
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
