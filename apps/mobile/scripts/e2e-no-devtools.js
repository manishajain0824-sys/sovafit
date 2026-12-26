/* global console */
// Loaded into Metro by scripts/mobile-e2e.sh only (NODE_OPTIONS --require); never part of the app.
//
// The Debug app shows an "Open debugger to view warnings." bar. A Maestro tap that lands on it (or the dev menu)
// asks Metro to open React Native DevTools (POST /open-debugger), and a window opens on the Mac in the middle of
// whatever the owner is doing. A simulator run never needs that window, so the ask is answered here, before
// Metro sees it, and who asked is written to the Metro log (apps/mobile/.expo-e2e-metro.log).
const http = require('node:http');

const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function emitWithoutDevtools(event, req, res) {
  if (event === 'request' && req && typeof req.url === 'string' && /^\/open-debugger(\?|$)/.test(req.url)) {
    console.warn(`[e2e] open-debugger asked by "${req.headers['user-agent'] ?? 'unknown'}": no window opened (e2e-no-devtools.js)`);
    req.resume();
    res.writeHead(200);
    res.end();
    return true;
  }
  return emit.apply(this, arguments);
};
