// A printer is remembered by its hardware address (MAC) and found again when the router gives it another IP (21 Dec, his note 924:
// «ip dymanic», «mac adress», «make connection automatic without needing to reset and assign again»).
// No real network is needed: the system's tables are given as text, the printers are small servers on this computer.
const net = require('net'); const NF = require('../lib/netfind'); const P = require('../lib/printing');
(async () => {
  let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
  // 1. the MAC, however the system writes it
  ok(NF.normMac('00-1B-63-84-45-E6') === '00:1b:63:84:45:e6' && NF.normMac('0:1b:63:9:85:15') === '00:1b:63:09:85:15' && NF.normMac('001b.6384.45e6') === '00:1b:63:84:45:e6' && NF.normMac('001B638445E6') === '00:1b:63:84:45:e6', 'a MAC reads the same from Windows, macOS, a switch and a label');
  ok(NF.normMac('hello') === '' && NF.normMac('') === '' && NF.normMac('00:1b:63') === '' && !NF.realMac('ff:ff:ff:ff:ff:ff') && !NF.realMac('01:00:5e:00:00:fb') && !NF.realMac('00:00:00:00:00:00') && NF.realMac('00:1b:63:84:45:e6'), 'what is not a device\'s own address is refused (words, «everyone», a group, zeros)');
  // 2. the three tables
  const WIN = '\r\nInterface: 192.168.1.20 --- 0x7\r\n  Internet Address      Physical Address      Type\r\n  192.168.1.1           a4-91-b1-22-10-01     dynamic\r\n  192.168.1.50          00-1b-63-84-45-e6     dynamic\r\n  192.168.1.255         ff-ff-ff-ff-ff-ff     static\r\n  224.0.0.22            01-00-5e-00-00-16     static\r\n';
  const MAC = '? (192.168.1.1) at a4:91:b1:22:10:1 on en0 ifscope [ethernet]\n? (192.168.1.50) at 0:1b:63:84:45:e6 on en0 ifscope [ethernet]\n? (192.168.1.77) at (incomplete) on en0 ifscope [ethernet]\n? (224.0.0.251) at 1:0:5e:0:0:fb on en0 ifscope permanent [ethernet]\n';
  const LIN = '192.168.1.1 dev eth0 lladdr a4:91:b1:22:10:01 REACHABLE\n192.168.1.50 dev eth0 lladdr 00:1b:63:84:45:e6 STALE\n192.168.1.77 dev eth0  FAILED\nfe80::1 dev eth0 lladdr a4:91:b1:22:10:01 router STALE\n';
  const PROC = 'IP address       HW type     Flags       HW address            Mask     Device\n192.168.1.50     0x1         0x2         00:1b:63:84:45:e6     *        eth0\n192.168.1.77     0x1         0x0         00:00:00:00:00:00     *        eth0\n';
  const want = JSON.stringify([{ ip: '192.168.1.1', mac: 'a4:91:b1:22:10:01' }, { ip: '192.168.1.50', mac: '00:1b:63:84:45:e6' }]);
  ok(JSON.stringify(NF.parseNeighbors(WIN)) === want, 'Windows «arp -a»: the devices and their MACs, without «everyone» and the groups');
  ok(JSON.stringify(NF.parseNeighbors(MAC)) === want, 'macOS «arp -an»: the same two (a zero dropped by the system is put back, an unanswered address is left out)');
  ok(JSON.stringify(NF.parseNeighbors(LIN)) === want, 'Linux «ip neigh»: the same two (a failed neighbour and IPv6 are left out)');
  ok(JSON.stringify(NF.parseNeighbors(PROC)) === JSON.stringify([{ ip: '192.168.1.50', mac: '00:1b:63:84:45:e6' }]), 'Linux /proc/net/arp: the answered one only');
  ok(NF.parseNeighbors('').length === 0 && NF.parseNeighbors('nonsense 1.2.3 at home').length === 0, 'an empty or strange table gives nothing, never an error');
  // 3. every address of a network, by its mask
  ok(NF.hostsOf('192.168.1.20', '255.255.255.0').length === 253 && !NF.hostsOf('192.168.1.20', '255.255.255.0').includes('192.168.1.20'), 'a /24 network: its 253 other addresses');
  const h23 = NF.hostsOf('192.168.1.20', '255.255.254.0'); ok(h23.length === 509 && h23[0] === '192.168.0.1' && h23.at(-1) === '192.168.1.254' && h23.includes('192.168.0.87'), 'a /23 network is searched whole: the printer on 192.168.0.87 is tried from a computer on 192.168.1.20');
  ok(NF.hostsOf('10.0.5.9', '255.0.0.0').length === 1021 && NF.hostsOf('10.0.5.9', '255.0.0.0')[0] === '10.0.4.1', 'a huge network is searched as the 1,022 addresses round the computer (seconds, not minutes)');
  const sn = NF.subnets({ eth0: [{ family: 'IPv4', address: '192.168.1.20', netmask: '255.255.254.0', internal: false }], wlan0: [{ family: 4, address: '10.10.0.7', netmask: '255.255.255.0', internal: false }], lo: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }], off: [{ family: 'IPv4', address: '169.254.3.3', netmask: '255.255.0.0', internal: false }] });
  ok(sn.length === 2 && sn[0].cidr === '192.168.0.0/23' && sn[1].cidr === '10.10.0.0/24', 'every network card with an address is searched (cable and Wi-Fi); the computer itself and a card with no address are not: ' + sn.map(x => x.cidr).join(', '));
  // 4. the printer moved: found again by its MAC
  const mk = () => new Promise(r => { const s = net.createServer(c => { c.on('data', () => {}); c.on('error', () => {}); }); s.listen(0, '127.0.0.1', () => r(s)); });
  const prn = await mk(); const port = prn.address().port; const MACA = '00:1b:63:84:45:e6';
  // the «network»: three addresses; the printer answers on 127.0.0.1 (its new address); the table knows it only after a knock
  let knocked = []; const probe = async (h, po, ms) => { knocked.push(h); return h === '127.0.0.1' ? P.probe('127.0.0.1', po, ms) : false; };
  const table = () => (knocked.includes('127.0.0.1') ? [{ ip: '127.0.0.1', mac: MACA }, { ip: '127.0.0.9', mac: 'a4:91:b1:22:10:01' }] : [{ ip: '127.0.0.9', mac: 'a4:91:b1:22:10:01' }]);
  const nets = () => [{ cidr: 'x', self: '127.0.0.5', hosts: ['127.0.0.9', '127.0.0.8', '127.0.0.1'] }];
  let r = await NF.findByMac('00-1B-63-84-45-E6', { probe, port, neighbors: async () => table(), subnets: nets });
  ok(r && r.host === '127.0.0.1' && r.port === port && r.open === true && knocked.length >= 3, 'a printer that left its address is found at its new one by its MAC (the search knocked on every address, then read the table)');
  knocked = ['127.0.0.1']; const n0 = knocked.length; r = await NF.findByMac(MACA, { probe, port, neighbors: async () => table(), subnets: nets });
  ok(r && r.host === '127.0.0.1' && knocked.length === n0 + 1, 'when the system already knows where the MAC lives, no search is made (one knock to be sure it prints)');
  r = await NF.findByMac('aa:bb:cc:dd:ee:01', { probe, port, neighbors: async () => table(), subnets: nets }); ok(r === null, 'a MAC that is nowhere on the network gives nothing (the printer is off or elsewhere)');
  r = await NF.findByMac('ff:ff:ff:ff:ff:ff', { probe, port, neighbors: async () => table(), subnets: nets }); ok(r === null, 'no search is made for what is not a MAC');
  prn.close(); await new Promise(z => setTimeout(z, 50)); knocked = [];
  r = await NF.findByMac(MACA, { probe, port, neighbors: async () => [{ ip: '127.0.0.1', mac: MACA }], subnets: nets }); ok(r === null, 'the MAC is seen but its printing port is shut: not offered as a printer');
  // 5. reading a printer's MAC, and the search naming it
  ok(await NF.macOf('192.168.1.50', { neighbors: async () => NF.parseNeighbors(WIN) }) === '00:1b:63:84:45:e6' && await NF.macOf('192.168.1.99', { neighbors: async () => NF.parseNeighbors(WIN) }) === null && await NF.macOf('printer.local', { neighbors: async () => [] }) === null, 'the MAC of the printer at an address is read from the system (nothing for an address it never met, or a name)');
  const p2 = await mk(); const sc = await P.scanNet({ subnets: ['127.0.0'], port: p2.address().port, timeoutMs: 300, extra: [], neighbors: async () => [{ ip: '127.0.0.1', mac: MACA }] });
  ok(sc.found.length >= 1 && sc.found.some(f => f.host === '127.0.0.1' && f.mac === MACA) && sc.scanned === 254, 'the printer search names each printer with its MAC (' + sc.found.length + ' found, ' + sc.scanned + ' addresses)'); p2.close();
  const info = P.netInfo(); ok(Array.isArray(info.subnets) && info.factory.includes('192.168.123.100') && info.factory.includes('192.168.192.168'), 'the app can say which networks this computer is on and which factory addresses it tries');
  console.log(fails ? fails + ' FAILED' : 'all ok'); process.exit(fails ? 1 : 0);
})();
