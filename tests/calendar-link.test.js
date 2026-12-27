// The private calendar link is ready before "Subscribe in Calendar" is tapped.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { addEventListener() {}, getElementById: () => null };
globalThis.window = new EventTarget();
const { store } = await import('../js/store.js');
const { session } = await import('../js/session.js');
const { ensureCalendar } = await import('../js/reminders.js');
const view = (await import('../js/views/reminders.js')).default;

let made, answer;
beforeEach(async () => {
    made = [];
    answer = async () => {};
    session.mode = 'firebase';
    await store.attach({
        mode: 'firebase', uid: 'u1',
        async start(cb) { cb.onSettings({ region: 'GB' }); cb.onLoaded(); },
        async writeSettings() {},
        setShared(path, data) { made.push([path, data]); return answer(); },
    });
});
const settle = () => new Promise((r) => setTimeout(r, 0));
const page = () => view.render({}).toString();

test('opening the screen makes the link, and Subscribe becomes a real link to it', async () => {
    assert.match(page(), /data-action="subscribe"/);
    view.mount();
    await settle();
    assert.equal(made.length, 1);
    assert.equal(made[0][1].uid, 'u1');
    const token = made[0][0].replace('calendars/', '');
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.match(page(), new RegExp(`<a [^>]*href="webcal://[^"]+/cal/${token}\\.ics"[^>]*>Subscribe in Calendar</a>`));
    assert.doesNotMatch(page(), /data-action="subscribe"/);
    view.mount();
    await settle();
    assert.equal(made.length, 1, 'opening the screen again keeps the same link');
});

test('a tap while the link is being made shares it instead of making a second one', async () => {
    let finish;
    answer = () => new Promise((r) => { finish = r; });
    const both = Promise.all([ensureCalendar(), ensureCalendar()]);
    await settle();
    finish();
    const [a, b] = await both;
    assert.equal(a, b);
    assert.equal(made.length, 1);
});

test('a refused link is not saved, and the next try works', async () => {
    answer = async () => { throw new Error('permission-denied'); };
    await assert.rejects(ensureCalendar(), /permission-denied/);
    assert.ok(!store.settings.calendarToken);
    assert.match(page(), /data-action="subscribe"/);
    answer = async () => {};
    assert.match(await ensureCalendar(), /\.ics$/);
});

test('a link made for one account is never saved to another', async () => {
    answer = async () => { store.uid = 'u2'; };
    await assert.rejects(ensureCalendar(), /another account/);
    assert.ok(!store.settings.calendarToken);
});

test('counts say "series", never "seriess"', () => {
    assert.match(page(), /0 series</);
    assert.match(page(), /0 titles</);
    assert.doesNotMatch(page(), /seriess/);
});
