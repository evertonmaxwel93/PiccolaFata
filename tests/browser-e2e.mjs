import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const SCREENSHOT_DIR = path.join(ROOT, '.tmp-screenshots');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
};

function findBrowserExecutable() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, 'http://127.0.0.1');
      const relPath = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.replace(/^\/+/, '');
      const safePath = path.normalize(path.join(ROOT, relPath));
      if (!safePath.startsWith(ROOT) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(safePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function waitForJsonEndpoint(url, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (_err) {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for CDP endpoint: ${url}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (e) => reject(e));
      this.ws.addEventListener('message', (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(msg.error.message));
          else res(msg.result);
        } else if (msg.method) {
          this.events.push(msg);
        }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      throw new Error(`Browser eval exception: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result ? res.result.value : undefined;
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

test('Real Chromium E2E: layout overflow, images, interactive catalog, bag drawer, XSS safety, and screenshots', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chrome/Edge found');
    return;
  }

  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const { server, port } = await startStaticServer();
  const cdpPort = 9345;
  const userDataDir = path.join(SCREENSHOT_DIR, 'chrome-profile-' + Date.now());

  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    const targets = await waitForJsonEndpoint(`http://127.0.0.1:${cdpPort}/json/list`);
    const pageTarget = targets.find((x) => x.type === 'page');
    assert.ok(pageTarget, 'Expected a CDP page target');

    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // Desktop viewport 1366x900
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    });

    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

    // Wait for document complete & all images loaded
    await cdp.eval(`new Promise((resolve) => {
      const check = () => {
        if (document.readyState === 'complete') resolve(true);
        else setTimeout(check, 50);
      };
      check();
    })`);
    await new Promise((r) => setTimeout(r, 500));

    // Capture Desktop Hero screenshot before scrolling
    const desktopShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'desktop-hero.png'), Buffer.from(desktopShot.data, 'base64'));

    // Scroll down through sections to trigger native lazy-loaded images and capture section screenshots
    await cdp.eval(`document.getElementById('vitrine').scrollIntoView({ behavior: 'instant' })`);
    await new Promise((r) => setTimeout(r, 350));
    const vitrineShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'desktop-vitrine.png'), Buffer.from(vitrineShot.data, 'base64'));

    await cdp.eval(`document.getElementById('kit-magico').scrollIntoView({ behavior: 'instant' })`);
    await new Promise((r) => setTimeout(r, 250));
    const builderShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'desktop-builder.png'), Buffer.from(builderShot.data, 'base64'));

    await cdp.eval(`window.scrollTo(0, document.body.scrollHeight)`);
    await new Promise((r) => setTimeout(r, 250));
    await cdp.eval(`window.scrollTo(0, 0)`);
    await new Promise((r) => setTimeout(r, 150));

    // 1. Assert all images (including lazy-loaded ones) loaded with naturalWidth > 0
    const imgStatus = await cdp.eval(`
      Array.from(document.images).map((img) => ({
        src: img.getAttribute('src'),
        complete: img.complete,
        naturalWidth: img.naturalWidth
      }))
    `);
    assert.ok(imgStatus.length >= 7);
    for (const img of imgStatus) {
      assert.ok(img.complete && img.naturalWidth > 0, `Image failed to load in browser: ${img.src}`);
    }

    // 2. Assert zero horizontal overflow on Desktop (1366px)
    const desktopOverflow = await cdp.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(desktopOverflow <= 0, `Desktop horizontal overflow detected: +${desktopOverflow}px`);

    // 3. Test interactive category tabs & search + empty state
    const filterResults = await cdp.eval(`(() => {
      document.getElementById('tab-presentes').click();
      const visiblePresentes = Array.from(document.querySelectorAll('.product-card')).filter((c) => !c.hidden).length;

      const search = document.getElementById('catalog-search');
      search.value = 'inexistente999';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const emptyShown = !document.getElementById('empty-catalog-state').hidden;

      document.getElementById('reset-catalog-btn').click();
      const visibleAfterReset = Array.from(document.querySelectorAll('.product-card')).filter((c) => !c.hidden).length;

      return { visiblePresentes, emptyShown, visibleAfterReset };
    })()`);
    assert.equal(filterResults.visiblePresentes, 2);
    assert.equal(filterResults.emptyShown, true);
    assert.equal(filterResults.visibleAfterReset, 6);

    // 4. Test Sacolinha add, drawer open, increment/decrement to 0, Escape close
    const bagFlow = await cdp.eval(`(() => {
      const addBtn = document.querySelector('[data-add-bag="planners-cadernos"]');
      addBtn.click();
      addBtn.click();
      const countAfterAdd = document.getElementById('header-bag-count').textContent;

      document.getElementById('bag-open-btn').click();
      const drawerVisible = !document.getElementById('bag-drawer').hidden;
      const qtyInDrawer = document.querySelector('.bag-drawer .qty-val')?.textContent;

      // Decrement twice to test boundary removal at 0
      const minusBtn = document.querySelector('.bag-drawer .qty-btn');
      minusBtn.click();
      document.querySelector('.bag-drawer .qty-btn').click();
      const countAfterZero = document.getElementById('header-bag-count').textContent;
      const emptyMsgPresent = Boolean(document.querySelector('.bag-empty-msg'));

      // Escape closes drawer and unlocks body scroll
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const drawerHiddenAfterEsc = document.getElementById('bag-drawer').hidden;
      const bodyOverflow = document.body.style.overflow;

      return { countAfterAdd, drawerVisible, qtyInDrawer, countAfterZero, emptyMsgPresent, drawerHiddenAfterEsc, bodyOverflow };
    })()`);
    assert.equal(bagFlow.countAfterAdd, '2');
    assert.equal(bagFlow.drawerVisible, true);
    assert.equal(bagFlow.qtyInDrawer, '2');
    assert.equal(bagFlow.countAfterZero, '0');
    assert.equal(bagFlow.emptyMsgPresent, true);
    assert.equal(bagFlow.drawerHiddenAfterEsc, true);
    assert.equal(bagFlow.bodyOverflow, '');

    // 5. Test Kit Mágico edge cases: 0 checkboxes selected + XSS attempt in note
    const kitFlow = await cdp.eval(`(() => {
      window.__xssTriggered = false;
      document.querySelectorAll('input[name="kit-items"]').forEach((cb) => {
        if (cb.checked) cb.click();
      });
      const note = document.getElementById('kit-note');
      note.value = '<img src=x onerror="window.__xssTriggered=true"> Entrega em Niterói & Laço #1';
      note.dispatchEvent(new Event('input', { bubbles: true }));

      return {
        xss: window.__xssTriggered,
        sumItems: document.getElementById('sum-items').textContent,
        counter: document.getElementById('kit-note-counter').textContent,
        href: document.getElementById('builder-whatsapp-btn').href
      };
    })()`);
    assert.equal(kitFlow.xss, false);
    assert.match(kitFlow.sumItems, /Sugestões livres/);
    assert.match(kitFlow.href, /^https:\/\/wa\.me\/5521983319142\?text=/);
    const parsedWa = new URL(kitFlow.href);
    assert.ok(parsedWa.searchParams.get('text').includes('Entrega em Niterói & Laço #1'));

    // 6. Test FAQ Accordion
    const faqFlow = await cdp.eval(`(() => {
      const btn2 = document.getElementById('faq-btn-2');
      btn2.click();
      return {
        btn1Expanded: document.getElementById('faq-btn-1').getAttribute('aria-expanded'),
        panel1Hidden: document.getElementById('faq-panel-1').hidden,
        btn2Expanded: btn2.getAttribute('aria-expanded'),
        panel2Hidden: document.getElementById('faq-panel-2').hidden
      };
    })()`);
    assert.equal(faqFlow.btn1Expanded, 'false');
    assert.equal(faqFlow.panel1Hidden, true);
    assert.equal(faqFlow.btn2Expanded, 'true');
    assert.equal(faqFlow.panel2Hidden, false);

    // 7. Test Mobile viewports (390x844 and narrow 320x640) for overflow & mobile menu
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true
    });
    await new Promise((r) => setTimeout(r, 200));

    const mobileShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'mobile-hero.png'), Buffer.from(mobileShot.data, 'base64'));

    const mobileFlow = await cdp.eval(`(() => {
      const overflow390 = document.documentElement.scrollWidth - window.innerWidth;
      const menuBtn = document.getElementById('mobile-menu-btn');
      menuBtn.click();
      const menuOpen = document.getElementById('main-nav').classList.contains('is-open');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const menuClosedOnEsc = !document.getElementById('main-nav').classList.contains('is-open');
      return { overflow390, menuOpen, menuClosedOnEsc };
    })()`);
    assert.ok(mobileFlow.overflow390 <= 0, `Mobile 390px overflow: +${mobileFlow.overflow390}px`);
    assert.equal(mobileFlow.menuOpen, true);
    assert.equal(mobileFlow.menuClosedOnEsc, true);

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 320,
      height: 640,
      deviceScaleFactor: 2,
      mobile: true
    });
    await new Promise((r) => setTimeout(r, 150));
    const overflow320 = await cdp.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(overflow320 <= 0, `Mobile 320px overflow: +${overflow320}px`);

    // 8. Assert zero runtime exceptions or console.error events
    const runtimeErrors = cdp.events.filter(
      (ev) =>
        ev.method === 'Runtime.exceptionThrown' ||
        (ev.method === 'Runtime.consoleAPICalled' && ev.params?.type === 'error')
    );
    assert.deepEqual(runtimeErrors, []);
  } finally {
    if (cdp) cdp.close();
    proc.kill();
    server.close();
  }
});
