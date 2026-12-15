import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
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

function findFreePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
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
  const cdpPort = await findFreePort();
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

    // 2. Assert zero horizontal overflow on Desktop (1366px) & anchor scroll clearance below sticky header
    const desktopMetrics = await cdp.eval(`(() => {
      document.getElementById('entrega-rj').scrollIntoView({ behavior: 'instant' });
      const headerBottom = document.getElementById('site-header').getBoundingClientRect().bottom;
      const bannerTop = document.querySelector('#entrega-rj .delivery-banner').getBoundingClientRect().top;
      window.scrollTo(0, 0);
      return {
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        headerBottom,
        bannerTop
      };
    })()`);
    assert.ok(desktopMetrics.overflow <= 0, `Desktop horizontal overflow detected: +${desktopMetrics.overflow}px`);
    assert.ok(desktopMetrics.bannerTop >= desktopMetrics.headerBottom, `Sticky header overlaps scrolled section (${desktopMetrics.bannerTop} < ${desktopMetrics.headerBottom})`);

    // 2b. Assert WCAG AA contrast ratios on visible text (including .section-eyebrow & .announcement-bar)
    const contrastFailures = await cdp.eval(`(() => {
      function parseRgb(str) {
        const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      }
      function blend(fg, bg) {
        const a = fg.a + bg.a * (1 - fg.a);
        return {
          r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
          g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
          b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
          a
        };
      }
      function getEffBg(el) {
        const chain = [];
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const c = parseRgb(getComputedStyle(cur).backgroundColor);
          if (c && c.a > 0) chain.unshift(c);
          if (c && c.a === 1) break;
          cur = cur.parentElement;
        }
        let acc = { r: 252, g: 241, b: 239, a: 1 };
        for (const c of chain) acc = blend(c, acc);
        return acc;
      }
      function lum(c) {
        const ch = [c.r, c.g, c.b].map((v) => {
          v /= 255;
          return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
      }
      function ratio(c1, c2) {
        const l1 = lum(c1), l2 = lum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      const bad = [];
      for (const el of document.querySelectorAll('h1,h2,h3,h4,p,a,button,span,dt,dd,label,strong,small')) {
        if (el.getAttribute('aria-hidden') === 'true' || el.classList.contains('sr-only')) continue;
        const txt = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('');
        if (!txt) continue;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
        const fg = parseRgb(cs.color);
        if (!fg) continue;
        const bg = getEffBg(el);
        const effFg = fg.a < 1 ? blend(fg, bg) : fg;
        const r = ratio(effFg, bg);
        const fs = parseFloat(cs.fontSize);
        const bold = parseInt(cs.fontWeight, 10) >= 700;
        const isLarge = fs >= 24 || (fs >= 18.66 && bold);
        const min = isLarge ? 3.0 : 4.5;
        if (r < min) bad.push({ cls: el.className, text: txt.slice(0, 30), ratio: +r.toFixed(2), min });
      }
      return bad;
    })()`);
    assert.deepEqual(contrastFailures, [], `WCAG AA contrast failures: ${JSON.stringify(contrastFailures)}`);

    // 3. Test interactive category tabs (including roving tabindex & Home/End keys) & search + empty state
    const filterResults = await cdp.eval(`(() => {
      const tabAll = document.getElementById('tab-all');
      const tabPres = document.getElementById('tab-presentes');
      const initialInactiveTabIndex = tabPres.tabIndex;

      tabAll.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      const activeAfterEnd = document.activeElement.id;
      const tabPresIndexAfterEnd = tabPres.tabIndex;
      const tabAllIndexAfterEnd = tabAll.tabIndex;
      const visiblePresentes = Array.from(document.querySelectorAll('.product-card')).filter((c) => !c.hidden).length;

      const search = document.getElementById('catalog-search');
      search.value = 'inexistente999';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const emptyShown = !document.getElementById('empty-catalog-state').hidden;

      document.getElementById('reset-catalog-btn').click();
      const visibleAfterReset = Array.from(document.querySelectorAll('.product-card')).filter((c) => !c.hidden).length;

      return { initialInactiveTabIndex, activeAfterEnd, tabPresIndexAfterEnd, tabAllIndexAfterEnd, visiblePresentes, emptyShown, visibleAfterReset };
    })()`);
    assert.equal(filterResults.initialInactiveTabIndex, -1);
    assert.equal(filterResults.activeAfterEnd, 'tab-presentes');
    assert.equal(filterResults.tabPresIndexAfterEnd, 0);
    assert.equal(filterResults.tabAllIndexAfterEnd, -1);
    assert.equal(filterResults.visiblePresentes, 2);
    assert.equal(filterResults.emptyShown, true);
    assert.equal(filterResults.visibleAfterReset, 6);

    // 4. Test Sacolinha empty CTA, add, focus preservation on +/-, focus trap on Tab/Shift+Tab, MAX_QTY=99, Escape close
    const emptyBagCta = await cdp.eval(`(() => {
      document.getElementById('bag-open-btn').click();
      const txt = document.getElementById('bag-whatsapp-btn').textContent.trim();
      document.getElementById('bag-close-btn').click();
      return txt;
    })()`);
    assert.doesNotMatch(emptyBagCta, /Pedir Itens/i, 'Empty bag CTA must not say Pedir Itens');

    const bagFlow = await cdp.eval(`(() => {
      const addBtn = document.querySelector('[data-add-bag="planners-cadernos"]');
      addBtn.click();
      document.getElementById('bag-open-btn').click();
      const drawerVisible = !document.getElementById('bag-drawer').hidden;

      // Focus + button inside drawer and click it -> focus must remain inside #bag-drawer!
      const plusBtn = document.querySelectorAll('.bag-drawer .qty-btn')[1];
      plusBtn.focus();
      plusBtn.click();
      const focusInsideAfterPlus = document.getElementById('bag-drawer').contains(document.activeElement);
      const countAfterAdd = document.getElementById('header-bag-count').textContent;
      const qtyInDrawer = document.querySelector('.bag-drawer .qty-val')?.textContent;

      return { countAfterAdd, drawerVisible, qtyInDrawer, focusInsideAfterPlus };
    })()`);
    assert.equal(bagFlow.countAfterAdd, '2');
    assert.equal(bagFlow.drawerVisible, true);
    assert.equal(bagFlow.qtyInDrawer, '2');
    assert.equal(bagFlow.focusInsideAfterPlus, true, 'Focus escaped #bag-drawer after clicking + quantity button');

    // Test real Shift+Tab focus trap inside open #bag-drawer
    await cdp.eval(`document.getElementById('bag-close-btn').focus()`);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    const trapCheck = await cdp.eval(`({
      insideModal: document.getElementById('bag-drawer').contains(document.activeElement),
      activeId: document.activeElement.id
    })`);
    assert.equal(trapCheck.insideModal, true, `Shift+Tab escaped modal dialog to: ${trapCheck.activeId}`);

    const bagCleanupAndMax = await cdp.eval(`(() => {
      // Decrement twice to 0 -> focus must remain inside #bag-drawer
      const minus1 = document.querySelector('.bag-drawer .qty-btn');
      minus1.focus();
      minus1.click();
      const minus2 = document.querySelector('.bag-drawer .qty-btn');
      minus2.focus();
      minus2.click();
      const focusInsideAfterRemove = document.getElementById('bag-drawer').contains(document.activeElement);
      const countAfterZero = document.getElementById('header-bag-count').textContent;
      const emptyMsgPresent = Boolean(document.querySelector('.bag-empty-msg'));

      // Escape closes drawer and unlocks body scroll
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const drawerHiddenAfterEsc = document.getElementById('bag-drawer').hidden;
      const bodyOverflow = document.body.style.overflow;

      // Multi-tab storage sync + MAX_QTY=99 boundary test
      localStorage.setItem('piccola_fata_bag_v1', JSON.stringify({ 'planners-cadernos': 99 }));
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'piccola_fata_bag_v1',
        newValue: JSON.stringify({ 'planners-cadernos': 99 })
      }));
      const countFromStorageEvent = document.getElementById('header-bag-count').textContent;
      const addBtn = document.querySelector('[data-add-bag="planners-cadernos"]');
      addBtn.click();
      const toastAt99 = document.getElementById('toast-region').textContent;
      document.getElementById('bag-open-btn').click();
      const plusDisabledAt99 = document.querySelectorAll('.bag-drawer .qty-btn')[1].disabled;
      document.getElementById('bag-clear-btn').click();
      document.getElementById('bag-close-btn').click();
      document.getElementById('toast-region').textContent = '';

      return {
        focusInsideAfterRemove,
        countAfterZero,
        emptyMsgPresent,
        drawerHiddenAfterEsc,
        bodyOverflow,
        countFromStorageEvent,
        toastAt99,
        plusDisabledAt99
      };
    })()`);
    assert.equal(bagCleanupAndMax.focusInsideAfterRemove, true);
    assert.equal(bagCleanupAndMax.countAfterZero, '0');
    assert.equal(bagCleanupAndMax.emptyMsgPresent, true);
    assert.equal(bagCleanupAndMax.drawerHiddenAfterEsc, true);
    assert.equal(bagCleanupAndMax.bodyOverflow, '');
    assert.equal(bagCleanupAndMax.countFromStorageEvent, '99');
    assert.doesNotMatch(bagCleanupAndMax.toastAt99, /adicionado à sacolinha/i);
    assert.equal(bagCleanupAndMax.plusDisabledAt99, true);

    // 5. Test Kit Mágico edge cases: 0 checkboxes selected + XSS attempt + emoji maxlength counter parity
    const kitFlow = await cdp.eval(`(() => {
      window.__xssTriggered = false;
      document.querySelectorAll('input[name="kit-items"]').forEach((cb) => {
        if (cb.checked) cb.click();
      });
      const note = document.getElementById('kit-note');
      const emojiMaxStr = ('🧚🏻‍♀️'.repeat(20) + 'a'.repeat(160)).slice(0, note.maxLength);
      note.value = emojiMaxStr;
      note.dispatchEvent(new Event('input', { bubbles: true }));
      const counterAtMax = document.getElementById('kit-note-counter').textContent;

      note.value = '<img src=x onerror="window.__xssTriggered=true"> Entrega em Niterói & Laço #1';
      note.dispatchEvent(new Event('input', { bubbles: true }));

      return {
        xss: window.__xssTriggered,
        counterAtMax,
        sumItems: document.getElementById('sum-items').textContent,
        counter: document.getElementById('kit-note-counter').textContent,
        href: document.getElementById('builder-whatsapp-btn').href
      };
    })()`);
    assert.equal(kitFlow.xss, false);
    assert.equal(kitFlow.counterAtMax, '300/300');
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

    // 7. Test Mobile viewports (390x844, 375x667, 360x800, 320x640) for true overflow, announcement bar, sparkle clearance & mobile menu
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true
    });
    await cdp.eval(`window.scrollTo({ top: 0, behavior: 'instant' }); document.activeElement?.blur?.();`);
    await new Promise((r) => setTimeout(r, 200));

    const mobileShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'mobile-hero.png'), Buffer.from(mobileShot.data, 'base64'));

    const mobileFlow = await cdp.eval(`(() => {
      const overflow390 = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const innerWidth390 = window.innerWidth;
      const firstDotDisplay = getComputedStyle(document.querySelectorAll('.announcement-dot')[0]).display;
      const sp1 = document.querySelector('.hero-sparkle-1').getBoundingClientRect();
      const pill = document.querySelector('.motto-pill').getBoundingClientRect();
      const sparkleOverlaps = !(sp1.right < pill.left || sp1.left > pill.right || sp1.bottom < pill.top || sp1.top > pill.bottom);

      const menuBtn = document.getElementById('mobile-menu-btn');
      menuBtn.click();
      const menuOpen = document.getElementById('main-nav').classList.contains('is-open');
      // Outside click closes menu
      document.querySelector('.hero-title').click();
      const menuClosedOnOutsideClick = !document.getElementById('main-nav').classList.contains('is-open');

      // Opening bag drawer also closes mobile menu
      menuBtn.click();
      document.getElementById('bag-open-btn').click();
      const menuClosedWhenBagOpened = !document.getElementById('main-nav').classList.contains('is-open');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      return { overflow390, innerWidth390, firstDotDisplay, sparkleOverlaps, menuOpen, menuClosedOnOutsideClick, menuClosedWhenBagOpened };
    })()`);
    assert.ok(mobileFlow.overflow390 <= 0 && mobileFlow.innerWidth390 === 390, `Mobile 390px overflow: +${mobileFlow.overflow390}px (innerWidth=${mobileFlow.innerWidth390})`);
    assert.equal(mobileFlow.firstDotDisplay, 'none', 'First announcement separator dot should be hidden when first announcement span is hidden on mobile');
    assert.equal(mobileFlow.sparkleOverlaps, false, 'Decorative .hero-sparkle-1 overlaps .motto-pill on mobile');
    assert.equal(mobileFlow.menuOpen, true);
    assert.equal(mobileFlow.menuClosedOnOutsideClick, true);
    assert.equal(mobileFlow.menuClosedWhenBagOpened, true);

    for (const vw of [375, 360, 320]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vw,
        height: 640,
        deviceScaleFactor: 2,
        mobile: true
      });
      await new Promise((r) => setTimeout(r, 150));
      const metrics = await cdp.eval(`({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        innerWidth: window.innerWidth,
        clientWidth: document.documentElement.clientWidth
      })`);
      assert.ok(
        metrics.overflow <= 0 && metrics.innerWidth === vw,
        `Mobile ${vw}px horizontal overflow detected: scrollWidth-clientWidth=+${metrics.overflow}px, innerWidth=${metrics.innerWidth} (expected ${vw})`
      );
    }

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
    await new Promise((r) => setTimeout(r, 350));
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch (_err) {
      // ignore Windows file lock race on exit
    }
  }
});
