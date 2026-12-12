// Vercel build for SAFEWAVE CONTROL: the SPA is served by Vercel at /, the API stays on the Spring Boot
// server. Browser calls to /api go through a Vercel rewrite (same origin, so the refresh cookie works);
// the WebSocket cannot be proxied by Vercel and connects straight to the API host instead.
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const api = (process.env.SAFEWAVE_API_ORIGIN ?? '').trim().replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(api)) {
  console.error('Set SAFEWAVE_API_ORIGIN to the API server, e.g. https://safewave-api.onrender.com');
  process.exit(1);
}
execSync('npx ng build control --base-href /', { cwd: root, stdio: 'inherit' });
const index = resolve(root, 'dist/control/index.html');
const html = readFileSync(index, 'utf8').replace(
  /<meta name="sw-realtime-url" content="[^"]*"\s*\/?>/,
  `<meta name="sw-realtime-url" content="${api.replace(/^https:/, 'wss:')}/ws" />`,
);
if (!html.includes(`${api.replace(/^https:/, 'wss:')}/ws`)) { console.error('Could not set the realtime URL'); process.exit(1); }
writeFileSync(index, html);
console.log('Control built for Vercel; realtime ->', `${api.replace(/^https:/, 'wss:')}/ws`);
