// Deep recursion runs, and endless recursion throws a RangeError that
// scripts can catch (Node allows about 10,800 simple frames).
function depth(n) { return n === 0 ? 0 : depth(n - 1) + 1; }
console.log(depth(9000));
function sum(n) {
  if (n === 0) return 0;
  var rest = sum(n - 1);
  return rest + n;
}
console.log(sum(5000));
var obj = { walk: function (n) { return n ? this.walk(n - 1) : "done"; } };
console.log(obj.walk(4000));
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
console.log(depth(100));
