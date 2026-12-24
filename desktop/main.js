// Zeto desktop: a thin shell around the hosted app (the same app, the same account) that adds what a browser cannot do:
// silent printing to the computer's printers, raw printing to network printers, a USB printer chooser, and a window that
// remembers its size. The app itself updates on the server; this shell rarely needs to change.
const { app, BrowserWindow, Menu, shell, session, ipcMain, dialog, net, nativeTheme, clipboard } = require('electron');
const path = require('path'); const fs = require('fs');
const printing = require('./lib/printing'); const { windowState } = require('./lib/state'); const { door, codeOf } = require('./lib/door');

// The hosted app. desktop/config.json carries the address and any extra origins (a custom domain later), so a domain move
// needs only that file changed; REVO_URL overrides it for local tests.
let CFG = {}; try { CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); } catch (e) { CFG = {}; }
const APP_URL = process.env.REVO_URL || CFG.appUrl || 'https://zeto.my/app/';
const APP_ORIGIN = new URL(APP_URL).origin;
const ORIGINS = [APP_ORIGIN].concat((CFG.extraOrigins || []).map(u => { try { return new URL(u).origin; } catch (e) { return null; } }).filter(Boolean));
const ours = origin => !origin || ORIGINS.some(o => String(origin).startsWith(o)) || String(origin).startsWith('file:');
const RELEASES_API = 'https://api.github.com/repos/hussain98898/revo/releases/latest';
const RELEASES_PAGE = 'https://github.com/hussain98898/revo/releases/latest';

app.setAppUserModelId('app.zeto.desktop');
if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
const state = windowState(app.getPath('userData'));

/* ---------- Opening Zeto (lib/door.js decides, here is what this computer can do for it) ---------- */
const START = path.join(__dirname, 'start.html'), DOOR_FILE = () => path.join(app.getPath('userData'), 'door.json'), DOOR_LOG = () => path.join(app.getPath('userData'), 'door.log');
const OURS = new URL('whatsnew.json', APP_URL).href, DATA = 'https://firestore.googleapis.com/generate_204', NEUTRAL = 'http://www.gstatic.com/generate_204';
let DOOR = null, said = { k: 'opening', code: 0 }, at = '', startP = Promise.resolve(), LOG = [], crashes = [];
// The report a person can copy for support: times, errors and the ways that were tried. Nothing of the restaurant, no name, no address.
function note(t) { LOG.push(new Date().toISOString().slice(0, 19).replace('T', ' ') + '  ' + t); if (LOG.length > 200) LOG = LOG.slice(-200); fs.writeFile(DOOR_LOG(), LOG.join('\n'), () => {}); }
const report = () => ['Zeto ' + app.getVersion() + ', ' + process.platform + ' ' + (process.getSystemVersion ? process.getSystemVersion() : '') + ' ' + process.arch + ', Electron ' + process.versions.electron].concat(LOG.slice(-60)).join('\n');
// A question on the side, in a session of its own that keeps nothing, through the computer's settings or straight.
const SIDES = {};
const side = way => (SIDES[way] = SIDES[way] || (async () => { const s = session.fromPartition('door-' + way, { cache: false }); await s.setProxy({ mode: way === 'direct' ? 'direct' : 'system' }); return s; })());
async function probe(way, url, ms, method) {
  const c = new AbortController(), t0 = Date.now(); let t = null; const end = new Promise(r => { t = setTimeout(() => { r({ ok: false, code: -7, ms }); try { c.abort(); } catch (e) { /* ended */ } }, ms); });
  const go = side(way).then(s => s.fetch(url, { method: method || 'HEAD', cache: 'no-store', signal: c.signal })).then(r => ({ ok: r.status < 500, status: r.status, ms: Date.now() - t0, date: Date.parse(r.headers.get('date') || '') || 0 }), e => ({ ok: false, code: codeOf(e), ms: Date.now() - t0 }));
  const r = await Promise.race([go, end]); clearTimeout(t); return r;
}
// The app's own page (start.html): on screen while Zeto is on its way, and when it cannot be reached.
function showStart() { at = 'start'; startP = new Promise(res => { const t = setTimeout(res, 1500); const ok = () => { clearTimeout(t); res(); }; if (win) win.loadFile(START).then(ok, ok); else ok(); }); return startP; }
const view = () => Object.assign({ version: app.getVersion() }, said);
function makeDoor() {
  return door({
    load: () => { startP.then(() => { if (win) win.loadURL(APP_URL).catch(() => { /* told by did-fail-load */ }); }); },
    stop: () => { try { if (win) win.webContents.stop(); } catch (e) { /* nothing was loading */ } },
    say: s => { said = s; if (!win) return; if (at !== 'start') showStart(); else win.webContents.send('door', view()); },
    ask: async way => { const [a, b] = await Promise.all([probe(way, OURS, 8000), probe(way, DATA, 8000)]); note('ask ' + way + ': zeto ' + (a.ok ? a.ms + ' ms' : a.code) + ', data ' + (b.ok ? b.ms + ' ms' : b.code)); return { ok: a.ok, acc: b.ok, code: a.code, ms: a.ms }; },
    neutral: async way => { const r = await probe(way, NEUTRAL, 6000, 'GET'); note('internet ' + way + ': ' + (r.ok ? r.status : r.code)); return { ok: r.ok, portal: r.ok && r.status !== 204, skew: r.date ? Date.now() - r.date : 0 }; },
    use: async way => { const s = session.defaultSession; await s.setProxy({ mode: way === 'direct' ? 'direct' : 'system' }); await s.closeAllConnections(); },
    names: async () => { app.configureHostResolver({ secureDnsMode: 'automatic', secureDnsServers: ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'] }); for (const s of [session.defaultSession, await side('system'), await side('direct')]) await s.clearHostResolverCache(); },
    // the page kept on this computer, never the restaurant's data (that lives in indexdb and localstorage)
    clean: async () => { const s = session.defaultSession; await s.clearStorageData({ origin: APP_ORIGIN, storages: ['serviceworkers', 'cachestorage'] }); await s.clearCache(); },
    kept: () => { try { const k = JSON.parse(fs.readFileSync(DOOR_FILE(), 'utf8')); return Date.now() - k.at < 7 * 86400000 && k.way === 'direct' ? 'direct' : ''; } catch (e) { return ''; } },
    keep: way => { fs.writeFile(DOOR_FILE(), JSON.stringify({ way, at: Date.now() }), () => {}); },
    note,
  });
}

function createWindow() {
  const st = state.get();
  win = new BrowserWindow({
    x: st.x, y: st.y, width: st.width, height: st.height, minWidth: 720, minHeight: 540,
    show: false, autoHideMenuBar: true, backgroundColor: nativeTheme.shouldUseDarkColors ? '#0C100E' : '#F3F4F6',
    title: 'زيتو', icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  state.track(win);
  if (st.maximized) win.maximize();
  if (st.fullscreen) win.setFullScreen(true);
  // The window is on screen as soon as the app's own page is drawn, before anything is asked of the network. (Up to 1.3.0 it stayed
  // hidden until Zeto itself had arrived: on a slow line pressing the icon seemed to do nothing.)
  const show = () => { if (win && !win.isVisible()) win.show(); };
  win.once('ready-to-show', show); setTimeout(show, 3000);
  const wc = win.webContents;
  DOOR = makeDoor(); said = { k: 'opening', code: 0 }; note('start');
  wc.on('did-navigate', (e, url, status) => {
    if (!/^https?:/.test(String(url || ''))) { at = 'start'; return; }
    at = 'app'; if (status >= 500) { note('http ' + status); DOOR.failed(-2); } else DOOR.opened();
  });
  wc.on('did-fail-load', (e, code, desc, url, isMain) => {
    // -3 is "aborted" (a normal redirect or a stopped load); a link to a mail or a phone program that did not open is not Zeto failing
    if (!isMain || code === -3 || !/^https?:/.test(String(url || '')) || !ours(url)) return;
    at = 'error'; DOOR.failed(code);
  });
  // Links to other sites open in the system browser; the app itself stays in this window.
  wc.setWindowOpenHandler(({ url }) => {
    // a preview of the restaurant's ordering site (same origin) opens in a phone-sized window; anything else goes to the system browser
    if (ours(url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 440, height: 860, autoHideMenuBar: true, webPreferences: { preload: undefined, sandbox: true, contextIsolation: true } } };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (/^https?:/.test(url) && !ours(url)) { e.preventDefault(); shell.openExternal(url); } });
  wc.on('page-title-updated', e => e.preventDefault());
  // The page stopped (its process ended): it says so and opens again by itself. When even the app's own page cannot live here
  // (three times in a minute), the person is offered the browser instead of a window that never comes.
  wc.on('render-process-gone', (e, d) => {
    if (!win || (d && d.reason === 'clean-exit')) return; const t = Date.now(); crashes = crashes.filter(x => t - x < 60000).concat([t]); at = 'error';
    if (crashes.length >= 4) { note('pages cannot run here: ' + (d && d.reason)); DOOR.shut(); dialog.showMessageBox(win, { type: 'warning', message: 'تعذّر فتح زيتو على هذا الكمبيوتر', detail: 'بياناتك محفوظة. اعمل من المتصفح الآن، وراسلنا على support@zeto.my.', buttons: ['فتح في المتصفح', 'إغلاق'], cancelId: 1, noLink: true }).then(r => { if (r.response === 0) shell.openExternal(APP_URL); }).catch(() => {}); return; }
    DOOR.gone(String((d && d.reason) || ''));
  });
  // A page that is only busy (a slow computer reading the system for the first time) is given time before it is opened again.
  let hung = null; win.on('unresponsive', () => { clearTimeout(hung); hung = setTimeout(() => { if (win) { note('page did not answer for 25 s'); wc.reload(); } }, 25000); }); win.on('responsive', () => clearTimeout(hung));
  win.on('closed', () => { clearTimeout(hung); if (DOOR) DOOR.shut(); win = null; });
  showStart().then(() => { if (win) DOOR.open(); });
}
// «إعادة المحاولة» on the app's own page, «إعادة التحميل» in the menu, and the system's own wish to be opened again
const openAgain = () => { if (!win) return; said = { k: 'opening', code: 0 }; DOOR.open(true); };

// Permissions: USB (the printers), notifications and full screen for our app; nothing else.
function setupPermissions(ses) {
  const allowed = new Set(['usb', 'notifications', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read', 'window-management']);
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(allowed.has(permission) && ours(details && details.requestingUrl)));
  ses.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && ours(origin));
  ses.setDevicePermissionHandler(details => details.deviceType === 'usb' && ours(details.origin));
  // The browser's USB chooser does not exist in Electron, so the list of printers is shown as a small dialog.
  ses.on('select-usb-device', (event, details, callback) => {
    event.preventDefault();
    const list = (details.deviceList || []).filter(d => d.productName || d.vendorId);
    if (!list.length) { dialog.showMessageBox(win, { type: 'info', message: 'لم تُعثر على أي طابعة USB', detail: 'وصّل الطابعة بكيبل USB وشغّلها ثم أعد المحاولة.', buttons: ['حسنًا'] }); return callback(); }
    const names = list.slice(0, 8).map(d => (d.productName || ('USB ' + d.vendorId + ':' + d.productId)).slice(0, 40));
    dialog.showMessageBox(win, { type: 'question', message: 'اختر الطابعة', detail: 'الأجهزة الموصولة بهذا الكمبيوتر الآن:', buttons: names.concat(['إلغاء']), cancelId: names.length, noLink: true })
      .then(r => callback(r.response < names.length ? list[r.response].deviceId : undefined)).catch(() => callback());
  });
}

// Silent printing of a ready HTML paper through the printer's own driver (the fallback when RAW data is refused).
function printHtmlSilent(printerName, html, widthMm) {
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({ show: false, width: 420, height: 800, webPreferences: { sandbox: true, contextIsolation: true } });
    const done = (err) => { try { w.destroy(); } catch (e) { /* gone */ } err ? reject(err) : resolve(true); };
    const timer = setTimeout(() => done(new Error('انتهت مهلة الطباعة')), 40000);
    w.webContents.once('did-finish-load', async () => {
      try {
        const px = await w.webContents.executeJavaScript('Math.max(document.body.scrollHeight, 200)');
        const widthMicrons = Math.round((Number(widthMm) || 80) * 1000); const heightMicrons = Math.max(60000, Math.round(px * 25.4 / 96 * 1000) + 8000);
        w.webContents.print({ silent: true, deviceName: printerName, printBackground: true, color: false, margins: { marginType: 'none' }, pageSize: { width: widthMicrons, height: heightMicrons } }, (ok, reason) => { clearTimeout(timer); ok ? done(null) : done(new Error(reason === 'Invalid deviceName provided' ? printing.MSG.noPrinter : 'لم تقبل الطابعة المهمة' + (reason ? ' (' + reason + ')' : ''))); });
      } catch (e) { clearTimeout(timer); done(e); }
    });
    w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  });
}

function setupIpc() {
  const okWin = e => e.sender === (win && win.webContents);
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, arch: process.arch, electron: process.versions.electron, url: APP_URL }));
  ipcMain.handle('printers:list', async e => { if (!okWin(e)) return []; try { const ps = await e.sender.getPrintersAsync(); return ps.map(p => ({ name: p.name, displayName: p.displayName || p.name, isDefault: !!p.isDefault, status: p.status })); } catch (err) { return []; } });
  ipcMain.handle('print:net', async (e, a) => { if (!okWin(e)) throw new Error('مرفوض'); return printing.printNet(a.host, a.port, a.bytes); });
  ipcMain.handle('print:probe', async (e, a) => { if (!okWin(e)) return false; return printing.probe(a.host, a.port); });
  // The printer search: every address of this computer's local networks, tried on the raw printing port.
  ipcMain.handle('print:scan', async (e, a) => { if (!okWin(e)) return { found: [], scanned: 0, subnets: [] }; return printing.scanNet({ port: a && a.port, timeoutMs: a && a.timeoutMs }); });
  // A printer is remembered by its hardware address: read it once, and find the printer again when its IP has changed.
  ipcMain.handle('print:mac', async (e, a) => { if (!okWin(e)) return null; return printing.macOf(a && a.host); });
  ipcMain.handle('print:findmac', async (e, a) => { if (!okWin(e)) return null; return printing.findByMac(a && a.mac, a && a.port); });
  ipcMain.handle('print:netinfo', async e => { if (!okWin(e)) return { subnets: [], factory: [] }; return printing.netInfo(); });
  ipcMain.handle('print:raw', async (e, a) => { if (!okWin(e)) throw new Error('مرفوض'); let list = []; try { list = await e.sender.getPrintersAsync(); } catch (err) { /* fine */ } return printing.printRawSystem(a.printer, a.bytes, list); });
  ipcMain.handle('print:html', async (e, a) => { if (!okWin(e)) throw new Error('مرفوض'); return printHtmlSilent(a.printer, String(a.html || ''), a.widthMm); });
  ipcMain.handle('app:openExternal', async (e, url) => { if (okWin(e) && /^https?:\/\//.test(String(url))) await shell.openExternal(String(url)); });
  ipcMain.handle('app:fullscreen', e => { if (okWin(e) && win) win.setFullScreen(!win.isFullScreen()); return !!(win && win.isFullScreen()); });
  ipcMain.handle('app:reload', e => { if (okWin(e)) openAgain(); });
  // The app's own page (start.html)
  ipcMain.handle('door:state', e => (okWin(e) ? view() : null));
  ipcMain.handle('door:retry', e => { if (okWin(e)) openAgain(); });
  ipcMain.handle('door:browser', e => { if (okWin(e)) return shell.openExternal(APP_URL); });
  ipcMain.handle('door:report', e => { if (okWin(e)) clipboard.writeText(report()); });
}

// Once a day: is there a newer desktop shell on the releases page? Only a notice; the person decides.
async function checkShellUpdate() {
  try {
    const last = Number(fs.existsSync(path.join(app.getPath('userData'), 'update-check')) ? fs.readFileSync(path.join(app.getPath('userData'), 'update-check'), 'utf8') : 0);
    if (Date.now() - last < 20 * 3600 * 1000) return;
    fs.writeFileSync(path.join(app.getPath('userData'), 'update-check'), String(Date.now()));
    const r = await net.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } }); if (!r.ok) return;
    const rel = await r.json(); const tag = String(rel.tag_name || '').replace(/^desktop-v|^v/, '');
    const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) > (y[i] || 0)) return true; if ((x[i] || 0) < (y[i] || 0)) return false; } return false; };
    if (!/^\d+\.\d+\.\d+$/.test(tag) || !newer(tag, app.getVersion()) || !win) return;
    const res = await dialog.showMessageBox(win, { type: 'info', message: 'نسخة جديدة من تطبيق زيتو للكمبيوتر (' + tag + ')', detail: 'بياناتك لا تتأثر. التنزيل من صفحة الإصدارات ثم التثبيت فوق النسخة الحالية.', buttons: ['تنزيل', 'لاحقًا'], cancelId: 1, noLink: true });
    if (res.response === 0) shell.openExternal(rel.html_url || RELEASES_PAGE);
  } catch (e) { /* offline or rate limited: try another day */ }
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const tpl = [
    ...(isMac ? [{ label: 'زيتو', submenu: [{ role: 'about', label: 'عن زيتو' }, { type: 'separator' }, { role: 'hide', label: 'إخفاء' }, { role: 'hideOthers', label: 'إخفاء الباقي' }, { role: 'unhide', label: 'إظهار الكل' }, { type: 'separator' }, { role: 'quit', label: 'إنهاء زيتو' }] }] : []),
    { label: 'تحرير', submenu: [{ role: 'undo', label: 'تراجع' }, { role: 'redo', label: 'إعادة' }, { type: 'separator' }, { role: 'cut', label: 'قص' }, { role: 'copy', label: 'نسخ' }, { role: 'paste', label: 'لصق' }, { role: 'selectAll', label: 'تحديد الكل' }] },
    { label: 'عرض', submenu: [{ label: 'إعادة التحميل', accelerator: 'CmdOrCtrl+R', click: openAgain }, { role: 'togglefullscreen', label: 'ملء الشاشة' }, { type: 'separator' }, { role: 'zoomIn', label: 'تكبير' }, { role: 'zoomOut', label: 'تصغير' }, { role: 'resetZoom', label: 'الحجم الطبيعي' }, { type: 'separator' }, { role: 'toggleDevTools', label: 'أدوات المطوّر' }] },
    { label: 'نافذة', submenu: [{ role: 'minimize', label: 'تصغير النافذة' }, ...(isMac ? [{ role: 'zoom', label: 'تكبير النافذة' }, { type: 'separator' }, { role: 'front', label: 'إحضار الكل للأمام' }] : [{ role: 'close', label: 'إغلاق' }])] },
    { label: 'مساعدة', submenu: [{ label: 'موقع زيتو', click: () => shell.openExternal(APP_ORIGIN + new URL(APP_URL).pathname.replace(/app\/$/, '')) }, { label: 'صفحة الإصدارات', click: () => shell.openExternal(RELEASES_PAGE) }, { type: 'separator' }, { label: 'الإصدار ' + app.getVersion(), enabled: false }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); if (!win.isVisible()) win.show(); win.focus(); } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => printing.shutdown());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
app.on('web-contents-created', (e, wc) => { wc.on('will-attach-webview', ev => ev.preventDefault()); });
app.whenReady().then(() => {
  setupPermissions(session.defaultSession); setupIpc(); buildMenu(); createWindow();
  setTimeout(checkShellUpdate, 25000);
  setTimeout(() => printing.warmUp(), 4000); // Windows: the print helper starts ahead of the first paper
});
