// A first page that neither arrives nor fails. A line that answers and then stalls gave no error, so the shell (which only
// reacted to a load that FAILED) kept an empty window for good (his note 35, 10 Dec: «zeto app not responding on mac and
// windows (not opening) make sure this doesn't happen again»).
// The watchdog is a clock around one load: started when a load of the app begins, stopped when the page has STARTED to
// arrive (the navigation is committed) or has failed (the fail handler shows the retry page itself). If it rings, the shell
// shows the retry page with «أعد المحاولة». A new load starts the clock again; it never rings twice for one load.
// Pure logic with no Electron in it, so it is tested as it is: test/watchdog.test.js.
function watchdog(ms, onHang, timers) {
  timers = timers || { set: setTimeout, clear: clearTimeout };
  let t = null;
  const stop = () => { if (t != null) { timers.clear(t); t = null; } };
  return {
    start() { stop(); t = timers.set(() => { t = null; onHang(); }, ms); },
    stop,
    armed: () => t != null,
  };
}
module.exports = { watchdog };
