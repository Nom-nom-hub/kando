// Copies the built web app (dist/) into server/web so that `go build` embeds
// the full app in the single server binary. Run after `npm run build`.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const target = join(root, 'server', 'web');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html was not found. Run "npm run build" first.');
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(dist, target, { recursive: true });
console.log(`Copied ${dist} to ${target} for the embedded web app.`);
