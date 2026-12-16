/* global output */
// This week's days (Monday first) as YYYY-MM-DD in this machine's time zone, which the simulator shares:
// output.mon ... output.sun, and output.today.
var NAMES = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
function iso(d) {
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
}
var now = new Date();
var offset = (now.getDay() + 6) % 7;
for (var i = 0; i < 7; i++) output[NAMES[i]] = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset + i));
output.today = iso(now);
