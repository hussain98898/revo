// The clock around a first page (lib/watchdog.js), with a fake clock: it rings once when nothing arrives, never after the
// page has started or failed, starts again with a new load, and a second start cancels the first.
const { watchdog } = require('../lib/watchdog');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
// a fake clock: timers kept in a list, time moved by hand
const clock = () => { let now = 0, id = 0; const list = []; return { set: (fn, ms) => { list.push({ id: ++id, at: now + ms, fn }); return id; }, clear: i => { const k = list.findIndex(x => x.id === i); if (k >= 0) list.splice(k, 1); }, tick: ms => { now += ms; list.filter(x => x.at <= now).sort((a, b) => a.at - b.at).forEach(x => { const k = list.indexOf(x); if (k >= 0) { list.splice(k, 1); x.fn(); } }); }, pending: () => list.length }; };
{ const c = clock(); let rang = 0; const d = watchdog(15000, () => rang++, c); d.start(); c.tick(14999); ok(rang === 0 && d.armed(), 'quiet for the whole 15 seconds');
  c.tick(1); ok(rang === 1 && !d.armed(), 'a page that never starts: the clock rings once at 15 s'); c.tick(60000); ok(rang === 1 && c.pending() === 0, 'and never again for that load'); }
{ const c = clock(); let rang = 0; const d = watchdog(15000, () => rang++, c); d.start(); c.tick(4000); d.stop(); c.tick(60000); ok(rang === 0 && c.pending() === 0, 'a page that started to arrive (or failed) stops the clock: no ring'); d.stop(); ok(!d.armed(), 'stopping twice is harmless'); }
{ const c = clock(); let rang = 0; const d = watchdog(15000, () => rang++, c); d.start(); c.tick(10000); d.start(); c.tick(10000); ok(rang === 0 && c.pending() === 1, 'a new load starts the clock again from zero (one clock, not two)'); c.tick(5000); ok(rang === 1, 'and it rings 15 s after the NEW load began'); }
{ const c = clock(); let rang = 0; const d = watchdog(15000, () => rang++, c); d.start(); c.tick(15000); d.start(); c.tick(3000); d.stop(); c.tick(30000); ok(rang === 1, 'after a ring, «أعد المحاولة» loads again under a fresh clock; when that page arrives, nothing rings'); }
{ let real = 0; const d = watchdog(30, () => real++); d.start(); setTimeout(() => { ok(real === 1, 'with the real clock it rings too'); console.log(fails ? fails + ' FAILED' : 'all ok'); process.exit(fails ? 1 : 0); }, 120); }
