// IsStrictlyEqual (§7.2.16) on one NaN value held in two places: NaN is
// unequal to itself, -0 equals 0. Cloudflare's challenge VM leaves its
// interpreter loop with `x = s.A, x !== x` (2026-11-30).
var n = NaN, z = -0;
var a = [n];
console.log(n === n, n !== n, a[0] === a[0], a[0] !== a[0], z === 0, z !== 0);
function stop(st) { var r = [void 0]; if (r[0] = st.A, r[0] !== r[0]) return "stop"; return "go"; }
console.log(stop({ A: NaN }), stop({ A: 7 }));
function sw(x) { switch (x) { case NaN: return "nan"; case 0: return "zero"; default: return "default"; } }
console.log(sw(NaN), sw(-0));
console.log([NaN].indexOf(NaN), [NaN].lastIndexOf(NaN), [NaN].includes(NaN), [-0].indexOf(0));
console.log(n == n, n != n, Object.is(n, n));
