// Live demo scenario across SAFEWAVE MOBILE and SAFEWAVE CONTROL (two browsers, one server).
import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const S = (process.env.SHOTS_DIR ?? 'screenshots') + '/';
fs.mkdirSync(S, { recursive: true });
const step = (m) => console.log('✔', m);
const expect = (cond, m) => { if (!cond) throw new Error('Expectation failed: ' + m); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const errs = [];
  const ctl = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const mob = await (await b.newContext({ viewport: { width: 412, height: 892 }, geolocation: { latitude: 0, longitude: 0 }, permissions: [] })).newPage();
  for (const [n, p] of [['control', ctl], ['mobile', mob]]) {
    p.on('pageerror', (e) => errs.push(`${n} PAGEERROR ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) errs.push(`${n} ${m.text()}`); });
  }

  // Organizer opens control and resets the demo.
  await ctl.goto(BASE + '/control/login'); await ctl.waitForTimeout(1500);
  await ctl.click('text=Elena'); await ctl.waitForURL('**/control/overview'); step('manager signed in to control');
  await ctl.goto(BASE + '/control/simulation'); await ctl.waitForTimeout(1500);
  ctl.once('dialog', (d) => d.accept());
  await ctl.click('text=Reset demo data'); await ctl.waitForTimeout(4000); step('demo reset');
  await ctl.goto(BASE + '/control/overview'); await ctl.waitForTimeout(5000);
  const before = await ctl.locator('.strip .stat').first().locator('.sv b').innerText();
  step('overview loaded, active incidents = ' + before.trim());
  const ws = await ctl.locator('.fest .faint').innerText(); step('control realtime: ' + ws.trim());

  // Participant reports congestion at Main Stage.
  await mob.goto(BASE + '/welcome'); await mob.waitForTimeout(1500);
  // The welcome screen opens with a short onboarding carousel.
  const skip = mob.locator('button:has-text("Skip")');
  if (await skip.isVisible()) { await skip.click(); await mob.waitForTimeout(800); }
  await mob.click('text=Try the demo as Ana'); await mob.waitForTimeout(3000);
  await mob.goto(BASE + '/report'); await mob.waitForTimeout(1500);
  await mob.click('text=Crowded area'); await mob.waitForTimeout(800);
  await mob.click('.zchip:has-text("Main Stage")');
  await mob.fill('#desc', 'Really packed at Main Stage, people pushing near the left barrier');
  await mob.click('button.submit'); await mob.waitForTimeout(2500);
  await mob.screenshot({ path: S + '1-mobile-sent.png' }); step('participant submitted report');

  // Dashboard updates in real time; AI classifies and raises attention.
  await ctl.waitForTimeout(4000);
  await ctl.screenshot({ path: S + '2-control-live.png' });
  const after = await ctl.locator('.strip .stat').first().locator('.sv b').innerText();
  expect(+after.trim() === +before.trim() + 1, 'dashboard updated in real time');
  step(`active incidents ${before.trim()} -> ${after.trim()} (no reload)`);
  const ins = await ctl.locator('sw-insight-card h3').allInnerTexts(); step('AI insights: ' + JSON.stringify(ins));
  // The live feed sits behind the "Live" tab of the Signals panel.
  await ctl.click('.sig [role=tab]:has-text("Live")'); await ctl.waitForTimeout(500);
  const feedTop = await ctl.locator('.feed li').first().innerText(); step('feed top: ' + feedTop.replace(/\n/g, ' | ').slice(0, 120));

  // Organizer opens the new incident, assigns staff, publishes an update.
  await ctl.goto(BASE + '/control/incidents'); await ctl.waitForTimeout(2500);
  await ctl.click('tbody tr:has-text("left barrier")'); await ctl.waitForTimeout(2500);
  const aiText = await ctl.locator('.ai-box').first().innerText(); step('AI triage: ' + aiText.replace(/\n/g, ' | ').slice(0, 200));
  const opt = await ctl.locator('.detail select option:not([value=""]):not([disabled])').first().getAttribute('value');
  await ctl.selectOption('.detail select', opt); await ctl.click('.detail button.primary:has-text("Assign")'); await ctl.waitForTimeout(2000); step('staff assigned');
  await ctl.fill('input[aria-label="Public update"]', 'Stewards are opening the side corridor. Please move towards the Central Stage for more space.');
  await ctl.click('.detail button:has-text("Send")'); await ctl.waitForTimeout(2500); step('public update sent');
  await ctl.screenshot({ path: S + '3-control-detail.png' });

  // Participant gets notified.
  await mob.waitForTimeout(1500);
  await mob.screenshot({ path: S + '4-mobile-toast.png' });
  await mob.goto(BASE + '/inbox'); await mob.waitForTimeout(2500);
  const st = await ctl.locator('.detail .sb.on').innerText(); step('report status now: ' + st);
  await mob.screenshot({ path: S + '5-mobile-inbox.png' });
  const notes = await mob.locator('.n b').allInnerTexts(); expect(notes.includes('Update on your report'), 'participant notified');
  step('participant notifications: ' + JSON.stringify(notes.slice(0, 4)));

  if (errs.length) { console.log('Console errors:\n' + errs.join('\n')); process.exitCode = 1; } else console.log('No console errors');
  await b.close();
})().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
