// Records the Control tutorial videos from the real app.
//
// Every chapter in frontend/projects/control/public/tutorial/chapters.json is played
// step by step in a real browser: a caption shows the step text and a cursor dot shows
// where to look. The result is one H.264 MP4 (+ poster) per chapter, and each step's
// start time is written back to chapters.json so the page can jump to it.
//
//   BASE=http://localhost:8080 TUTORIAL_ADMIN_PASSWORD=... node tutorial-videos.mjs [chapterId...]
//   DRY=1 node tutorial-videos.mjs     # check every selector quickly, no video
//
// Run it against a local demo (it assigns one incident). Needs ffmpeg on PATH.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '../frontend/projects/control/public/tutorial');
const FILE = join(OUT, 'chapters.json');
const BASE = (process.env.BASE ?? 'http://localhost:8080') + '/control';
const DRY = !!process.env.DRY;
const W = 1280, H = 800;
const only = process.argv.slice(2);
const data = JSON.parse(readFileSync(FILE, 'utf8'));
const tmp = join(HERE, '.tutorial-raw');
const sleep = (ms) => new Promise((r) => setTimeout(r, DRY ? Math.min(ms, 150) : ms));

/** Caption bar, chapter title card and cursor dot, re-created after every full page load. */
const overlay = () => {
  const css = `
    #tut-cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483646;max-width:880px;width:calc(100% - 80px);
      display:flex;gap:14px;align-items:flex-start;padding:14px 20px;border-radius:18px;background:rgba(10,12,16,.88);backdrop-filter:blur(10px);
      border:1px solid rgba(255,255,255,.14);color:#fff;font:500 17px/1.45 'Geist Variable',system-ui,sans-serif;box-shadow:0 18px 50px rgba(0,0,0,.5);
      transition:opacity .25s;pointer-events:none}
    #tut-cap b{flex:none;font:700 12px/1 'JetBrains Mono Variable',monospace;color:#151a02;background:#d4ff3a;border-radius:999px;padding:6px 9px;margin-top:2px}
    #tut-cap:empty{opacity:0}
    #tut-dot{position:fixed;left:0;top:0;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;z-index:2147483647;pointer-events:none;
      background:rgba(212,255,58,.35);border:2px solid #d4ff3a;box-shadow:0 0 0 6px rgba(212,255,58,.12);opacity:0;
      transition:left .6s cubic-bezier(.3,.7,.2,1),top .6s cubic-bezier(.3,.7,.2,1),opacity .3s,transform .15s}
    #tut-dot.on{opacity:1} #tut-dot.tap{transform:scale(.7)}
    #tut-card{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:radial-gradient(circle at 30% 20%,#2a3311,#0b0d10 65%);
      color:#fff;font-family:'Bricolage Grotesque Variable','Geist Variable',system-ui,sans-serif;text-align:center;transition:opacity .5s}
    #tut-card small{display:block;font:600 14px/1 'JetBrains Mono Variable',monospace;letter-spacing:.14em;color:#d4ff3a;margin-bottom:18px}
    #tut-card h1{font-size:54px;line-height:1.05;margin:0 0 14px;font-weight:700} #tut-card p{font:400 20px/1.4 'Geist Variable',sans-serif;color:#c9ccd3;max-width:720px;margin:0 auto}`;
  const add = () => {
    if (document.getElementById('tut-cap')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const cap = document.createElement('div'); cap.id = 'tut-cap'; document.body.appendChild(cap);
    const dot = document.createElement('div'); dot.id = 'tut-dot'; document.body.appendChild(dot);
    const s = window.__tutState;
    if (s?.cap) cap.innerHTML = s.cap;
    if (s?.dot) { dot.style.left = s.dot[0] + 'px'; dot.style.top = s.dot[1] + 'px'; dot.classList.add('on'); }
  };
  window.__tutState = JSON.parse(sessionStorage.getItem('tut') || '{}');
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
};

async function sessionFor(browser, who) {
  if (who === 'login') return undefined;
  const ctx = await browser.newContext({ viewport: { width: W, height: H } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/login'); await p.waitForTimeout(1200);
  if (who === 'admin') {
    const pw = process.env.TUTORIAL_ADMIN_PASSWORD;
    if (!pw) throw new Error('Set TUTORIAL_ADMIN_PASSWORD to record the admin steps.');
    await p.fill('input[type=email]', 'admin@demo.safewave.app');
    await p.fill('input[type=password]', pw);
    await p.click('button[type=submit]');
  } else {
    await p.click(`text=${who === 'staff' ? 'Mihai' : 'Elena'}`);
  }
  await p.waitForURL('**/overview', { timeout: 15000 });
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

async function record(browser, ch) {
  // Refresh tokens rotate on use, so every chapter (and account switch) signs in afresh.
  const sessions = {};
  for (const who of new Set([ch.as, ...ch.steps.map((s) => s.as).filter(Boolean)])) sessions[who] = await sessionFor(browser, who);
  const ctx = await browser.newContext({
    viewport: { width: W, height: H }, deviceScaleFactor: 1, reducedMotion: 'no-preference',
    storageState: sessions[ch.as], ...(DRY ? {} : { recordVideo: { dir: tmp, size: { width: W, height: H } } }),
  });
  await ctx.addInitScript(overlay);
  const page = await ctx.newPage();
  const t0 = Date.now();
  page.on('pageerror', (e) => console.warn(`  [${ch.id}] page error: ${e.message}`));

  const setState = (patch) => page.evaluate((patch) => {
    const s = { ...(window.__tutState || {}), ...patch }; window.__tutState = s; sessionStorage.setItem('tut', JSON.stringify(s));
    const cap = document.getElementById('tut-cap'); if (cap && 'cap' in patch) cap.innerHTML = patch.cap;
    const dot = document.getElementById('tut-dot');
    if (dot && patch.dot) { dot.style.left = patch.dot[0] + 'px'; dot.style.top = patch.dot[1] + 'px'; dot.classList.add('on'); }
    if (dot && patch.dot === null) dot.classList.remove('on');
  }, patch);

  const point = async (sel) => {
    const loc = page.locator(sel).filter({ visible: true }).first();
    await loc.waitFor({ state: 'visible', timeout: 8000 });
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    if (!b) return loc;
    const x = Math.round(b.x + Math.min(b.width / 2, 60)), y = Math.round(b.y + b.height / 2);
    await setState({ dot: [x, y] });
    await page.mouse.move(x, y, { steps: 8 });
    await sleep(700);
    return loc;
  };
  const tap = async () => { await page.evaluate(() => document.getElementById('tut-dot')?.classList.add('tap')); await sleep(160); await page.evaluate(() => document.getElementById('tut-dot')?.classList.remove('tap')); };
  const go = async (path) => {
    const link = page.locator(`nav a[href$="${path}"]`).first();
    if (page.url().startsWith(BASE) && !page.url().endsWith('/login') && await link.isVisible().catch(() => false)) {
      await point(`nav a[href$="${path}"]`); await tap(); await link.click();
    } else {
      await page.goto(BASE + path);
    }
    await page.waitForLoadState('domcontentloaded');
  };

  const run = async (a) => {
    if (a.go) return go(a.go);
    if (a.wait) return sleep(a.wait);
    if (a.waitUrl) return page.waitForURL(a.waitUrl, { timeout: 15000 });
    if (a.point) return point(a.point);
    if (a.click) { const l = await point(a.click); await tap(); return l.click(); }
    if (a.scrollTo) { const l = page.locator(a.scrollTo).filter({ visible: true }).first(); await l.waitFor({ timeout: 8000 }); await setState({ dot: null }); await l.evaluate((e) => e.scrollIntoView({ behavior: 'smooth', block: 'center' })); return sleep(900); }
    if (a.scrollY != null) { await setState({ dot: null }); await page.evaluate((y) => { (document.querySelector('main') || document.scrollingElement).scrollTo({ top: y, behavior: 'smooth' }); window.scrollTo({ top: y, behavior: 'smooth' }); }, a.scrollY); return sleep(800); }
    if (a.selectNth) { const l = await point(a.selectNth); const v = await l.evaluate((s, i) => s.options[Math.min(i, s.options.length - 1)]?.value, a.index); return l.selectOption(v ?? ''); }
    if (a.type) { const l = await point(a.type); await tap(); await l.click(); return l.pressSequentially(a.text, { delay: DRY ? 0 : 38 }); }
    if (a.key) return page.keyboard.press(a.key);
    if (a.hoverAt) { const l = page.locator(a.hoverAt).first(); const b = await l.boundingBox(); const x = b.x + b.width * (a.fx ?? 0.5), y = b.y + b.height * 0.5; await setState({ dot: [Math.round(x), Math.round(y)] }); return page.mouse.move(x, y, { steps: 12 }); }
    throw new Error('Unknown action ' + JSON.stringify(a));
  };

  // Title card.
  if (ch.as === 'login') await page.goto(BASE + '/login'); else await page.goto(BASE + '/overview');
  await page.waitForTimeout(DRY ? 300 : 1500);
  const n = ch.steps.length;
  await page.evaluate(({ i, t, s }) => {
    const c = document.createElement('div'); c.id = 'tut-card';
    c.innerHTML = `<div><small>CHAPTER ${i}</small><h1></h1><p></p></div>`;
    c.querySelector('h1').textContent = t; c.querySelector('p').textContent = s; document.body.appendChild(c);
  }, { i: data.chapters.indexOf(ch) + 1, t: ch.title, s: ch.summary });
  await sleep(2600);
  await page.evaluate(() => { const c = document.getElementById('tut-card'); c.style.opacity = '0'; setTimeout(() => c.remove(), 600); });
  await sleep(500);

  const timings = [];
  for (const [i, step] of ch.steps.entries()) {
    if (step.as && step.as !== ch.as) {
      await ctx.clearCookies();
      await ctx.addCookies(sessions[step.as].cookies);
    }
    timings.push(Math.max(0, (Date.now() - t0) / 1000 - 0.3));
    const esc = step.text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    await setState({ cap: `<b>${i + 1}/${n}</b><span>${esc}</span>` });
    for (const a of step.actions) {
      try { await run(a); } catch (e) { throw new Error(`[${ch.id}] step ${i + 1} ${JSON.stringify(a)}: ${e.message.split('\n')[0]}`); }
    }
    // Leave time to read the caption: ~16 characters a second, at least 2.4 s.
    await sleep(Math.max(2400, step.text.length * 62 - 1200));
  }
  await setState({ cap: '', dot: null });
  await sleep(600);
  const duration = (Date.now() - t0) / 1000;
  const video = page.video();
  await ctx.close();
  if (!DRY) {
    const raw = await video.path();
    const mp4 = join(OUT, `${ch.id}.mp4`), jpg = join(OUT, `${ch.id}.jpg`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-c:v', 'libx264', '-preset', 'slow', '-crf', '30', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', '-an', mp4]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1.2', '-i', mp4, '-frames:v', '1', '-q:v', '5', '-vf', 'scale=640:-2', jpg]);
    ch.video = `${ch.id}.mp4`; ch.poster = `${ch.id}.jpg`;
    ch.duration = Math.round(duration);
    ch.steps.forEach((s, i) => { s.at = Math.round(timings[i] * 10) / 10; });
  }
  console.log(`✔ ${ch.id}: ${n} steps, ${Math.round(duration)} s`);
}

mkdirSync(tmp, { recursive: true });
const browser = await chromium.launch();
try {
  const chapters = data.chapters.filter((c) => !only.length || only.includes(c.id));
  for (const ch of chapters) await record(browser, ch);
  if (!DRY) writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
} finally {
  await browser.close();
  for (const f of readdirSync(tmp)) rmSync(join(tmp, f));
  rmSync(tmp, { recursive: true, force: true });
}
