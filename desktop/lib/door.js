// How the computer app opens Zeto (his note 1115, 23 Dec: «upon downloading users find app is not connected to the internet and require
// internet ... even tho there's internet in their laptop», above all on Windows).
// What was wrong up to 1.3.0: ONE try; every error of that try, whatever it was (the network changed under it, an old proxy left by a
// VPN, an antivirus, a wrong clock, a page that stopped), showed the same page, «this computer needs the internet the first time»; and
// a slow line was cut at 15 seconds and began again from nothing.
// Now: a small page of the app itself is on screen at once. A try that fails is made again by itself. When it fails twice, the server
// is asked on the side in two ways, as the computer is set and with no proxy, and the way that answers is taken. A slow load is left
// alone. Only when no way answers is something said, and what is said is what was found. The asking goes on, so the app opens by
// itself the moment it can, and «افتح في المتصفح» is there meanwhile.
// Pure logic with nothing of Electron in it: test/door.test.js runs it as it is, with a made-up computer.

// What Chromium's error numbers (net_error_list.h) mean for the person at the computer.
const PROXY = [-111, -115, -120, -121, -127, -130, -131, -136, -140, -327, -336], NAMES = [-105, -137, -800, -801, -802, -803], GUARD = [-10, -20, -22, -138];
function meaning(code) {
  const c = Number(code) || 0;
  if (c === -201) return 'clock'; if (c <= -200 && c >= -218) return 'cert'; if (PROXY.includes(c)) return 'proxy'; if (NAMES.includes(c)) return 'names'; if (GUARD.includes(c)) return 'guard'; if (c === -106) return 'none';
  return 'net';
}
// The same errors come by name from a request made on the side.
const BY_NAME = { ERR_FAILED: -2, ERR_TIMED_OUT: -7, ERR_ACCESS_DENIED: -10, ERR_BLOCKED_BY_CLIENT: -20, ERR_NETWORK_CHANGED: -21, ERR_BLOCKED_BY_ADMINISTRATOR: -22, ERR_CONNECTION_CLOSED: -100, ERR_CONNECTION_RESET: -101, ERR_CONNECTION_REFUSED: -102, ERR_CONNECTION_ABORTED: -103, ERR_CONNECTION_FAILED: -104,
  ERR_NAME_NOT_RESOLVED: -105, ERR_INTERNET_DISCONNECTED: -106, ERR_SSL_PROTOCOL_ERROR: -107, ERR_ADDRESS_UNREACHABLE: -109, ERR_TUNNEL_CONNECTION_FAILED: -111, ERR_SSL_VERSION_OR_CIPHER_MISMATCH: -113, ERR_PROXY_AUTH_UNSUPPORTED: -115, ERR_CONNECTION_TIMED_OUT: -118, ERR_SOCKS_CONNECTION_FAILED: -120, ERR_PROXY_AUTH_REQUESTED: -127, ERR_PROXY_CONNECTION_FAILED: -130,
  ERR_MANDATORY_PROXY_CONFIGURATION_FAILED: -131, ERR_PROXY_CERTIFICATE_INVALID: -136, ERR_NAME_RESOLUTION_FAILED: -137, ERR_NETWORK_ACCESS_DENIED: -138, ERR_CERT_COMMON_NAME_INVALID: -200, ERR_CERT_DATE_INVALID: -201, ERR_CERT_AUTHORITY_INVALID: -202, ERR_CERT_INVALID: -207, ERR_EMPTY_RESPONSE: -324, ERR_NO_SUPPORTED_PROXIES: -336, ERR_DNS_TIMED_OUT: -803 };
const codeOf = e => { const m = /ERR_[A-Z0-9_]+/.exec(String((e && (e.message || e)) || '')); return m ? BY_NAME[m[0]] || -2 : /timeout|abort/i.test(String((e && (e.name + e.message)) || '')) ? -7 : -2; };

/* d, what the computer offers:
     load()        begin loading Zeto in the window        stop()      give up on the load that is under way
     say(s)        show the app's own page in this state: { k, code }; k: opening, slow, none, blocked, proxy, portal, clock, server, gone
     ask(way)      our server and the accounts' service, on the side, through 'system' or 'direct': { ok, acc, code, ms }
     neutral(way)  an address that is not ours: { ok, portal, skew }
     use(way)      the window goes that way from now on    names()     a second name service beside the computer's own
     clean()       drop the kept copy of the page (never the restaurant's data)
     kept()/keep(way)  the way that worked last time       note(text)  one line in the report for support
     later(fn, ms)/cancel(t)/now() */
function door(d) {
  const later = d.later || setTimeout, cancel = d.cancel || clearTimeout, now = d.now || Date.now, note = d.note || (() => {});
  let st = 'shut', way = 'system', tries = 0, turn = 0, waits = 0, code = 0, named = false, cleaned = false, falls = [], timers = [], shown = '';
  const after = (ms, fn) => { const my = turn; timers.push(later(() => { if (my === turn) fn(); }, ms)); };
  const fresh = s => { turn++; timers.forEach(cancel); timers = []; st = s; }; // whatever was planned before belongs to the past
  const say = (k, c) => { shown = k; d.say({ k, code: c || 0 }); };
  const other = w => (w === 'direct' ? 'system' : 'direct');
  const best = r => { const full = w => r[w] && r[w].ok && r[w].acc !== false; return full(way) ? way : full(other(way)) ? other(way) : r[way].ok ? way : r[other(way)].ok ? other(way) : null; };
  const both = f => Promise.all([f('system'), f('direct')]).then(a => ({ system: a[0] || {}, direct: a[1] || {} }));
  const take = async w => { if (w === way) return; note('way: ' + w); way = w; await d.use(w); };

  function go() {
    fresh('loading'); d.load();
    after(3500, onSide); after(9000, () => { if (st === 'loading') say('slow'); });
    after(90000, () => { note('stalled'); d.stop(); failed(-7); }); // nothing at all for a minute and a half: a fresh connection
  }
  // The load is under way and nothing has come yet. The person's own setting may be what is slow (Windows looks for a proxy before its
  // first request): the server is asked on the side both ways, and only when the other way answers and this one does not, it is taken.
  async function onSide() {
    const my = turn, r = {}; let end = null; const enough = new Promise(res => { end = res; });
    // the other way answered: this one has two and a half seconds more
    const got = w => a => { r[w] = a || {}; if (r.system && r.direct) end(); else if (w !== way && r[w].ok && r[w].acc !== false) later(end, 2500); };
    d.ask('system').then(got('system')); d.ask('direct').then(got('direct')); await enough; if (my !== turn || st !== 'loading') return; r.system = r.system || {}; r.direct = r.direct || {}; const w = best(r);
    if (w && w !== way && !r[way].ok) { d.stop(); const m2 = turn; await take(w); if (m2 === turn) go(); }
  }
  async function find() {
    fresh('asking'); const my = turn, here = () => my === turn;
    let r = await both(d.ask); if (!here()) return;
    if (!best(r) && !named && [code, r.system.code, r.direct.code].some(c => meaning(c) === 'names')) { named = true; note('second name service'); await d.names(); if (!here()) return; r = await both(d.ask); if (!here()) return; }
    const w = best(r);
    if (w && tries < 8) {
      await take(w); if (!here()) return;
      if (tries >= 4 && !cleaned) { cleaned = true; note('clean copy'); await d.clean(); if (!here()) return; } // the server answers and the page still does not open: the copy kept here is damaged
      return after(tries < 3 ? 0 : 1200 * (tries - 2), go);
    }
    const a = await both(d.neutral); if (!here()) return; const net = a.system.ok || a.direct.ok; const m = [code, r.system.code, r.direct.code].map(meaning), skew = Math.max(Math.abs(a.system.skew || 0), Math.abs(a.direct.skew || 0));
    const k = m.includes('clock') || skew > 12 * 3600000 ? 'clock' : w ? 'server' : a.system.portal || a.direct.portal ? 'portal' : !net ? 'none' : m.includes('guard') || m.includes('cert') ? 'blocked' : m.includes('proxy') ? 'proxy' : m[1] === 'names' && m[2] === 'names' ? 'server' : 'blocked';
    note('found: ' + k); st = 'waiting'; say(k, code); if (w) tries = 7; // the server answers: one try after each pause from now on
    after([4000, 6000, 10000, 15000][Math.min(waits++, 3)], find);
  }
  function failed(c) {
    code = Number(c) || -2; tries++; note('error ' + code + ' (' + meaning(code) + '), try ' + tries + ', ' + way); fresh('failed');
    say(shown && shown !== 'gone' ? shown : 'opening', code);
    // most first errors pass by themselves: the network changed under the load, the Wi-Fi was still waking up
    if (tries === 1 && !['clock', 'cert', 'proxy'].includes(meaning(code))) after(700, go); else find();
  }
  return {
    // the first opening, «إعادة المحاولة», and «إعادة التحميل» from the menu
    async open(pressed) { fresh('opening'); tries = 0; waits = 0; cleaned = false; if (pressed) { shown = ''; note('pressed'); } const k = d.kept && d.kept(); const my = turn; if (!pressed && k && k !== way) await take(k); if (my === turn) go(); },
    opened() { if (st === 'loading') { fresh('open'); shown = ''; note('open, ' + way); if (d.keep) d.keep(way); } },
    failed(c) { if (st === 'loading') failed(c); else if (st === 'open') { tries = 0; waits = 0; failed(c); } },
    // the page itself stopped (its process ended): opened again by itself, twice in five minutes at most, then the person decides
    gone(why) { note('page stopped: ' + why); const t = now(); falls = falls.filter(x => t - x < 300000).concat([t]); fresh('gone'); say('gone', 0); if (falls.length <= 2) after(1500, () => { tries = 0; waits = 0; shown = ''; go(); }); },
    shut() { fresh('shut'); },
    state: () => ({ st, way, tries, k: shown || 'opening', code }),
  };
}
module.exports = { door, meaning, codeOf };
