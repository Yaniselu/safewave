import { chromium } from 'playwright';
const BASE = 'http://localhost:8080';
const OUT = '/tmp/claude-0/s/001182375843/scratchpad/shots/new';
const b = await chromium.launch();
const errors = [];
const watch = (p, tag) => { p.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag} console: ${m.text()}`); }); };

// ---------- control as admin
const ctl = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); watch(ctl, 'ctl');
await ctl.goto(BASE + '/control/login'); await ctl.waitForTimeout(1200);
await ctl.fill('input[type=email]', 'admin@demo.safewave.app');
await ctl.fill('input[type=password]', 'LocalAdmin-2026!');
await ctl.click('button[type=submit]'); await ctl.waitForURL('**/control/overview', { timeout: 15000 });
for (const p of ['lineup', 'safety', 'accounts', 'audit']) {
  await ctl.goto(BASE + '/control/' + p); await ctl.waitForTimeout(3500);
  await ctl.screenshot({ path: `${OUT}/ctl-${p}.png` });
}
// close a walkway on the safety page: two clicks on the map
await ctl.goto(BASE + '/control/safety'); await ctl.waitForTimeout(3500);
await ctl.click('button:has-text("Walkway stretch")');
const map = await ctl.locator('.mapcard').boundingBox();
await ctl.mouse.click(map.x + map.width * 0.45, map.y + map.height * 0.55); await ctl.waitForTimeout(500);
await ctl.mouse.click(map.x + map.width * 0.58, map.y + map.height * 0.45); await ctl.waitForTimeout(800);
await ctl.screenshot({ path: `${OUT}/ctl-safety-pick.png` });
console.log('hint:', await ctl.locator('.hint').innerText());

// ---------- mobile as Ana
const mctx = await b.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mob = await mctx.newPage(); watch(mob, 'mob');
await mob.goto(BASE + '/welcome'); await mob.waitForTimeout(1500);
const skip = mob.locator('text=Skip'); if (await skip.isVisible().catch(() => false)) { await skip.click(); await mob.waitForTimeout(600); }
await mob.click('text=Try the demo as Ana'); await mob.waitForTimeout(3500);
await mob.screenshot({ path: `${OUT}/mob-home.png` });
await mob.goto(BASE + '/lineup'); await mob.waitForTimeout(2500); await mob.screenshot({ path: `${OUT}/mob-lineup.png` });
await mob.evaluate(() => document.querySelector('ion-content')?.scrollToPoint(0, 700)); await mob.waitForTimeout(800);
await mob.screenshot({ path: `${OUT}/mob-lineup-2.png` });
await mob.goto(BASE + '/squad'); await mob.waitForTimeout(2500); await mob.screenshot({ path: `${OUT}/mob-squad.png` });
await mob.goto(BASE + '/map?squad=1'); await mob.waitForTimeout(5000); await mob.screenshot({ path: `${OUT}/mob-map-squad.png` });
// walk to the toilets, start live, demo walk
await mob.goto(BASE + '/map?go=TOILET'); await mob.waitForTimeout(5000); await mob.screenshot({ path: `${OUT}/mob-route.png` });
await mob.click('button:has-text("Start")'); await mob.waitForTimeout(2500); await mob.screenshot({ path: `${OUT}/mob-live.png` });
const demo = mob.locator('button:has-text("Demo walk")');
if (await demo.isVisible()) { await demo.click(); await mob.waitForTimeout(6000); await mob.screenshot({ path: `${OUT}/mob-live-walk.png` }); }
console.log('turn:', await mob.locator('.turn').innerText().catch(() => 'none'));
console.log(errors.length ? errors.join('\n') : 'No console errors');
await b.close();
