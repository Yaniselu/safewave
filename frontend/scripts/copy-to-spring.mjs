// Copies both built SPAs into the Spring Boot static folder: mobile at /, control at /control/.
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(root, '../backend/src/main/resources/static');
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(resolve(root, 'dist/mobile'), target, { recursive: true });
cpSync(resolve(root, 'dist/control'), resolve(target, 'control'), { recursive: true });
console.log('Copied SPAs to', target);
