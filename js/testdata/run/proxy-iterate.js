// A proxy's get trap sees a symbol key as the symbol (§10.5.8): for-of
// over a proxied array reads Symbol.iterator through the trap.
var arr = [{a: 1, b: 2}, {a: 3, b: 4}];
var keys = [];
var p = new Proxy(arr, { get(t, k, r) { keys.push(typeof k); return Reflect.get(t, k, r); } });
for (const {a, b} of p) console.log(a, b);
console.log(keys.indexOf("symbol") >= 0);
const q = new Proxy([1, 2], { get(t, k) { if (k === Symbol.iterator) return t[k].bind(t); return t[k]; } });
for (const x of q) console.log(x);
var seen = [];
var h = new Proxy({}, {
  has(t, k) { seen.push(typeof k === "symbol" ? k.toString() : k); return false; },
  set(t, k, v) { seen.push("set " + (typeof k === "symbol" ? k.description : k)); t[k] = v; return true; },
});
var s = Symbol("tag");
console.log(s in h, "x" in h);
h[s] = 1;
console.log(seen.join(","));
