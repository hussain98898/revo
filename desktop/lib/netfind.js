// A network printer is remembered by its hardware address (MAC), not by its IP.
// The router may hand a printer a new IP after a power cut, a new router or a lease that ran out; the MAC never changes. So:
//  - neighbors(): the computer's own table of the devices it has talked to on its networks (ip -> mac). No admin rights, no
//    native module: Windows and macOS `arp -a`, Linux `ip neigh` (or /proc/net/arp).
//  - macOf(ip): knock on the printer once (so the system learns its MAC), then read the table.
//  - findByMac(mac): the printer does not answer where it used to. Knock on every address of this computer's networks (that fills
//    the table), then read where that MAC lives now. Returns the new address, or null when the printer is off or elsewhere.
//  - subnets(): every network this computer is on, with ALL its addresses by its mask (a /23 or /22 office network is searched
//    whole, not only the 254 addresses beside the computer).
// Everything takes its tools as arguments, so the tests run it against made-up tables and printers.
const os = require('os'); const fs = require('fs'); const { execFile } = require('child_process');

// 'aa:bb:cc:dd:ee:ff' whatever the system wrote: 00-1B-63-84-45-E6 (Windows), 0:1b:63:84:45:e6 (macOS drops zeros), 001b.6384.45e6
function normMac(m) {
  let s = String(m || '').trim().toLowerCase(); if (!s) return '';
  if (/^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/.test(s)) s = s.replace(/\./g, '').replace(/(..)(?=.)/g, '$1:');
  const parts = s.split(/[:-]/); if (parts.length !== 6 || !parts.every(p => /^[0-9a-f]{1,2}$/.test(p))) { const h = s.replace(/[^0-9a-f]/g, ''); if (h.length !== 12 || /[^0-9a-f:.\- ]/.test(s)) return ''; return h.replace(/(..)(?=.)/g, '$1:'); }
  return parts.map(p => p.padStart(2, '0')).join(':');
}
// a real device's own address: not «everyone», not a group address, not empty
const realMac = m => !!m && m !== 'ff:ff:ff:ff:ff:ff' && m !== '00:00:00:00:00:00' && !(parseInt(m.slice(0, 2), 16) & 1);
const isIp = h => /^(\d{1,3}\.){3}\d{1,3}$/.test(String(h || '')) && String(h).split('.').every(n => Number(n) <= 255);

// The neighbour table as text -> [{ ip, mac }]. Understands the three ways the systems write it.
function parseNeighbors(text) {
  const out = []; const seen = {};
  String(text || '').split(/\r?\n/).forEach(line => {
    let ip = '', mac = '';
    let m = /^\s*((?:\d{1,3}\.){3}\d{1,3})\s+dev\s+\S+.*?\slladdr\s+([0-9a-fA-F:]{11,17})/.exec(line);                          // Linux: ip neigh
    if (m) { ip = m[1]; mac = m[2]; }
    if (!ip) { m = /\(((?:\d{1,3}\.){3}\d{1,3})\)\s+at\s+([0-9a-fA-F:.\-]{11,17})/.exec(line); if (m) { ip = m[1]; mac = m[2]; } } // macOS, Linux: arp -an
    if (!ip) { m = /^\s*((?:\d{1,3}\.){3}\d{1,3})\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})\b/.exec(line); if (m) { ip = m[1]; mac = m[2]; } } // Windows: arp -a
    if (!ip) { m = /^((?:\d{1,3}\.){3}\d{1,3})\s+0x\S+\s+0x(\S+)\s+([0-9a-fA-F:]{17})/.exec(line); if (m && m[2] !== '0') { ip = m[1]; mac = m[3]; } } // Linux: /proc/net/arp
    if (!ip || !isIp(ip)) return; mac = normMac(mac); if (!realMac(mac)) return;
    const last = Number(ip.split('.')[3]); if (last === 255 || /^(22[4-9]|23\d)\./.test(ip)) return;
    if (!seen[ip]) { seen[ip] = 1; out.push({ ip, mac }); }
  });
  return out;
}

const runText = (cmd, args, ms) => new Promise(resolve => { try { execFile(cmd, args, { timeout: ms || 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err && !stdout ? '' : String(stdout || ''))); } catch (e) { resolve(''); } });
async function neighbors() {
  let text = '';
  if (process.platform === 'win32') text = await runText('arp', ['-a']);
  else if (process.platform === 'darwin') text = await runText('/usr/sbin/arp', ['-an']);
  else { text = await runText('ip', ['neigh']); if (!text) { try { text = fs.readFileSync('/proc/net/arp', 'utf8'); } catch (e) { text = ''; } } if (!text) text = await runText('arp', ['-an']); }
  return parseNeighbors(text);
}

const toInt = ip => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0) >>> 0;
const toIp = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
// Every address of one network of this computer. A mask wider than /22 (more than 1022 addresses) is searched as the /22
// round the computer itself: a home or restaurant network is never larger, and a larger one would take minutes.
function hostsOf(self, netmask) {
  if (!isIp(self)) return []; const mask = isIp(netmask) ? toInt(netmask) : 0xffffff00; const floor = 0xfffffc00; // /22
  const m = (mask >>> 0) < floor ? floor : (mask >>> 0); const me = toInt(self); const net = (me & m) >>> 0; const size = (~m >>> 0) + 1; const out = [];
  for (let i = 1; i < size - 1; i++) { const a = (net + i) >>> 0; if (a !== me) out.push(toIp(a)); }
  return out;
}
function subnets(ifaces) {
  const ifs = ifaces || os.networkInterfaces(); const out = [];
  Object.keys(ifs).forEach(name => (ifs[name] || []).forEach(a => {
    const v4 = a.family === 'IPv4' || a.family === 4; if (!v4 || a.internal || !isIp(a.address)) return;
    const p = a.address.split('.').map(Number); if (p[0] === 169 && p[1] === 254) return; // no address was given to this card
    const hosts = hostsOf(a.address, a.netmask); if (!hosts.length) return;
    const bits = isIp(a.netmask) ? toInt(a.netmask).toString(2).replace(/0/g, '').length : 24; const shown = Math.max(22, bits);
    const base = toIp((toInt(a.address) & (shown >= 32 ? 0xffffffff : (0xffffffff << (32 - shown)) >>> 0)) >>> 0) + '/' + shown;
    if (!out.some(x => x.cidr === base)) out.push({ name, self: a.address, netmask: a.netmask || '255.255.255.0', cidr: base, hosts });
  }));
  return out.slice(0, 4);
}

// Many at a time, never all at once.
async function sweep(hosts, port, probe, opts) {
  opts = opts || {}; const conc = Math.max(8, Math.min(128, Number(opts.concurrency) || 96)); const timeout = Math.max(120, Math.min(2000, Number(opts.timeoutMs) || 350)); const open = []; let i = 0;
  const worker = async () => { while (i < hosts.length) { const h = hosts[i++]; const t0 = Date.now(); let ok = false; try { ok = await probe(h, port, timeout); } catch (e) { ok = false; } if (ok) open.push({ host: h, port, ms: Date.now() - t0 }); } };
  await Promise.all(Array.from({ length: Math.min(conc, hosts.length) }, worker));
  return open;
}

// The MAC of the device at this address (null when it does not answer the network at all).
async function macOf(host, deps) {
  deps = deps || {}; if (!isIp(host)) return null; const nb = deps.neighbors || neighbors;
  if (deps.probe) { try { await deps.probe(host, deps.port || 9100, 700); } catch (e) { /* the knock is what matters */ } }
  const row = (await nb()).find(x => x.ip === host); return row ? row.mac : null;
}

// Where does this MAC live now? { host, port, open } or null. `open` says the printing port answers there.
async function findByMac(mac, deps) {
  deps = deps || {}; const want = normMac(mac); if (!realMac(want)) return null;
  const port = Number(deps.port) || 9100; const nb = deps.neighbors || neighbors; const probe = deps.probe;
  const pick = async rows => { const hit = rows.filter(x => x.mac === want); for (const r of hit) { let open = true; if (probe) { try { open = await probe(r.ip, port, 900); } catch (e) { open = false; } } if (open) return { host: r.ip, port, open: true }; } return null; };
  // 1. the system may already know (the printer spoke on the network since it moved)
  let found = await pick(await nb()); if (found) return found;
  // 2. knock on every address of this computer's networks, then ask the system again
  const nets = deps.subnets ? deps.subnets() : subnets(); const hosts = []; nets.forEach(n => n.hosts.forEach(h => { if (!hosts.includes(h)) hosts.push(h); }));
  if (!hosts.length || !probe) return null;
  await sweep(hosts, port, probe, { timeoutMs: deps.timeoutMs || 300, concurrency: deps.concurrency });
  found = await pick(await nb()); return found;
}

module.exports = { normMac, realMac, isIp, parseNeighbors, neighbors, hostsOf, subnets, sweep, macOf, findByMac };
