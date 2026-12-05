// index.html must preload every module app.js imports (directly or not), so
// the browser fetches them in parallel instead of one import level at a time.
// sw.js must cache the same files for offline use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

function graph(entry) {
    const seen = new Set();
    const walk = (file) => {
        const rel = relative(root, file);
        if (seen.has(rel)) return;
        seen.add(rel);
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s+['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
            const target = normalize(join(dirname(file), m[1] || m[2]));
            assert.ok(existsSync(target), `${rel} imports a missing file: ${m[1] || m[2]}`);
            walk(target);
        }
    };
    walk(join(root, entry));
    return seen;
}

test('every module app.js loads is preloaded and cached', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const sw = readFileSync(join(root, 'sw.js'), 'utf8');
    const preloaded = new Set([...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]).filter((h) => !h.startsWith('http')));
    const modules = graph('js/app.js');
    for (const m of modules) {
        assert.ok(preloaded.has(m), `index.html is missing <link rel="modulepreload" href="${m}">`);
        assert.ok(sw.includes(`'${m}'`), `sw.js SHELL_FILES is missing '${m}'`);
    }
    for (const p of preloaded) assert.ok(modules.has(p), `index.html preloads ${p}, which app.js no longer imports`);
});

test('the preloaded Firebase SDK matches js/firebase.js', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    const v = /const V = '([\d.]+)'/.exec(readFileSync(join(root, 'js/firebase.js'), 'utf8'))[1];
    for (const m of html.matchAll(/firebasejs\/([\d.]+)\//g)) assert.equal(m[1], v);
});
