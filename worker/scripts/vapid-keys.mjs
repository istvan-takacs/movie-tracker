#!/usr/bin/env node
// Makes the VAPID key pair notifications are signed with.
//   node worker/scripts/vapid-keys.mjs
// Writes the private key to worker/.dev.vars (gitignored) and the public key
// to worker/wrangler.toml and js/config.js. Then upload the private key:
//   cd worker && grep '^VAPID_PRIVATE_KEY=' .dev.vars | cut -d= -f2- | npx wrangler secret put VAPID_PRIVATE_KEY
// Making new keys later stops notifications on every device until each one
// turns them on again, so the script refuses unless you pass --force.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const devVars = join(root, 'worker', '.dev.vars');
const toml = join(root, 'worker', 'wrangler.toml');
const config = join(root, 'js', 'config.js');

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const existing = existsSync(devVars) ? readFileSync(devVars, 'utf8') : '';
if (/^VAPID_PRIVATE_KEY=./m.test(existing) && !process.argv.includes('--force')) {
    console.error('worker/.dev.vars already has a VAPID key. Pass --force to replace it (every device must then turn notifications on again).');
    process.exit(1);
}

const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publicKey = b64url(await crypto.subtle.exportKey('raw', kp.publicKey));
const { d } = await crypto.subtle.exportKey('jwk', kp.privateKey);

const vars = existing.replace(/^VAPID_PRIVATE_KEY=.*\n?/m, '');
writeFileSync(devVars, `${vars}${vars && !vars.endsWith('\n') ? '\n' : ''}VAPID_PRIVATE_KEY=${d}\n`, { mode: 0o600 });
writeFileSync(toml, readFileSync(toml, 'utf8').replace(/^VAPID_PUBLIC_KEY = ".*"$/m, `VAPID_PUBLIC_KEY = "${publicKey}"`));
writeFileSync(config, readFileSync(config, 'utf8').replace(/^export const vapidPublicKey = '.*';$/m, `export const vapidPublicKey = '${publicKey}';`));
console.log('Public key written to worker/wrangler.toml and js/config.js.');
console.log('Private key written to worker/.dev.vars. Upload it with:');
console.log("  cd worker && grep '^VAPID_PRIVATE_KEY=' .dev.vars | cut -d= -f2- | npx wrangler secret put VAPID_PRIVATE_KEY");
