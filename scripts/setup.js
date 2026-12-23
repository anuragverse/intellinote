import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));

function create(target, example, edit = (text) => text) {
  if (existsSync(path(target))) return;
  writeFileSync(path(target), edit(readFileSync(path(example), 'utf8')));
  console.log(`Created ${target}`);
}

create('server/.env', 'server/.env.example', (text) =>
  text.replace(/^JWT_SECRET=$/m, `JWT_SECRET=${randomBytes(48).toString('base64url')}`),
);
create('web/.env.local', 'web/.env.example');
