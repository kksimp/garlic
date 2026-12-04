// Deep recursion runs, and endless recursion throws a RangeError that
// scripts can catch (Node allows about 10,800 simple frames; Garlic 4,000,
// which its native stack holds with room, interp.ail MAX_DEPTH).
function depth(n) { return n === 0 ? 0 : depth(n - 1) + 1; }
console.log(depth(3900));
function sum(n) {
  if (n === 0) return 0;
  var rest = sum(n - 1);
  return rest + n;
}
console.log(sum(3000));
var obj = { walk: function (n) { return n ? this.walk(n - 1) : "done"; } };
console.log(obj.walk(3000));
function forever(n) { return forever(n + 1) + 1; }
try {
  forever(0);
} catch (e) {
  console.log(e instanceof RangeError, e.name, e.message);
}
var hops = 0;
function viaForEach(n) { hops++; if (n > 0) [n - 1].forEach(viaForEach); }
viaForEach(1000);
console.log(hops);
try {
  (function again() { again(); })();
} catch (e) {
  console.log("again", e.message);
}
// Through a native that calls back, each level costs more native stack:
// it throws RangeError too, not a crash.
function viaMap(n) { return [n].map(function (x) { return x === 0 ? 0 : 1 + viaMap(x - 1); })[0]; }
try {
  viaMap(100000);
} catch (e) {
  console.log("map", e.name);
}
function viaSort(n) { var r = 0; [2, 1].sort(function (a, b) { if (r === 0) r = n === 0 ? 1 : 1 + viaSort(n - 1); return a - b; }); return r; }
try {
  viaSort(100000);
} catch (e) {
  console.log("sort", e.name);
}
function nested(n) { return n === 0 ? 0 : (1 + (0 + (0 + (0 + (0 + (0 + nested(n - 1))))))); }
try {
  nested(100000);
} catch (e) {
  console.log("nested", e.name);
}
console.log(depth(100));
