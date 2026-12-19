/* global output */
// output.tomorrow = tomorrow's date as YYYY-MM-DD in this machine's time zone (the simulator shares it), like localToday() in the app.
// Not toISOString(): that is UTC, which is a day off just after midnight in India.
var d = new Date();
d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
output.tomorrow = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
