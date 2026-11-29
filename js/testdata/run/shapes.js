// Property tables and shared shapes (js/vm/props.ail): objects that gain the
// same keys share a shape; changing one must never change another.
function P(x, y) { this.x = x; this.y = y; }
const a = new P(1, 2), b = new P(3, 4);
Object.defineProperty(a, "x", { enumerable: false });
console.log(Object.keys(a).join(","), Object.keys(b).join(","));
delete b.x;
console.log(JSON.stringify(a), JSON.stringify(b), "x" in b, a.x);
b.x = 5;
console.log(Object.keys(b).join(","), b.x);
const c = { p: 1, q: 2 }, d = { p: 1, q: 2 };
Object.freeze(c);
c.p = 9; d.p = 9;
console.log(c.p, d.p, Object.isFrozen(d));
Object.defineProperty(d, "q", { get() { return "got"; }, set(v) { this.r = v; }, configurable: true });
d.q = 7;
console.log(d.q, d.r, c.q, Object.getOwnPropertyDescriptor(c, "q").value);
// Many keys: past the small table, past the largest shared shape.
const big = {}, big2 = {};
for (let i = 0; i < 40; i++) { big["k" + i] = i; big2["k" + i] = i * 2; }
for (let i = 0; i < 40; i += 3) delete big["k" + i];
console.log(Object.keys(big).length, big.k1, big.k3, big.k39, big2.k39, big2.k0);
big.k0 = "again";
console.log(Object.keys(big).slice(-2).join(","), Object.keys(big2).length);
// Dictionary-like objects with distinct first keys.
const dicts = [];
for (let i = 0; i < 100; i++) { const o = {}; o["id" + i] = i; o.v = i; dicts.push(o); }
console.log(dicts[99].id99, dicts[50].v, Object.keys(dicts[7]).join(","));
// Re-adding a deleted key moves it to the end; for-in sees each once.
const e = { a: 1, b: 2, c: 3 };
delete e.a; e.a = 4;
const seen = [];
for (const k in e) seen.push(k + "=" + e[k]);
console.log(seen.join(" "));
// Functions share the shape of length, name, prototype.
const f = function f1(u, v) {}, g = function () {};
f.extra = 1;
console.log(f.length, f.name, g.length, g.name === "g", Object.getOwnPropertyNames(f).filter(k => k != "arguments" && k != "caller").join(","), "extra" in g);
console.log(f.prototype.constructor === f, Object.getOwnPropertyNames(g.prototype).join(","));
