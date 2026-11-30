function* g(a, b = 2) { let x = yield a; try { yield x + b; } finally { console.log("fin"); } return 9; }
const it = g(1);
console.log(JSON.stringify(it.next()), JSON.stringify(it.next(5)), JSON.stringify(it.next()), JSON.stringify(it.next()));
const it2 = g(1); it2.next(); it2.next(3); console.log(JSON.stringify(it2.return(42)));
const it3 = g(1); it3.next(); try { it3.throw(new Error("boom")); } catch (e) { console.log("caught", e.message); }
function* d() { const r = yield* [1,2,3]; yield* g(7); return r; }
console.log([...d()].join(","));
async function af(x) { const a = await x; let s = 0; for (const v of [1,2,3]) { s += await v; } try { await Promise.reject(new Error("r")); } catch (e) { s += 100; } return a + s; }
af(Promise.resolve(10)).then(v => console.log("async", v));
const arrow = async () => { await null; return this === undefined ? "u" : typeof this; };
arrow().then(v => console.log("arrow", v));
async function* ag() { yield 1; const x = await Promise.resolve(2); yield x; }
(async () => { const out = []; for await (const v of ag()) out.push(v); console.log("agen", out.join(",")); })();
function* bad(a = (() => { throw new Error("param"); })()) {}
try { bad(); } catch (e) { console.log("param err at call", e.message); }
async function badA(a = (() => { throw new Error("aparam"); })()) {}
badA().catch(e => console.log("async param rejects", e.message));
function* counter() { let i = 0; while (true) { const cmd = yield i++; if (cmd === "stop") return "stopped"; } }
const c = counter(); c.next(); c.next(); console.log(JSON.stringify(c.next("stop")));
function* fl() { for (const x of [1,2]) { try { yield x; } finally { console.log("f", x); } } }
for (const v of fl()) { console.log("v", v); break; }
class A { x = 1; #p = 2; static s = 5; constructor(a) { this.a = a; } get p() { return this.#p; } m() { return this.a + this.x; } static { A.t = 7; } }
class B extends A { y = this.x + 10; constructor(a, b) { super(a); this.b = b; } m() { return super.m() * 2 + this.b; } }
const b = new B(3, 4); console.log(b.m(), b.y, b.p, A.s, A.t, b instanceof A);
class C extends B {}
const c = new C(1, 2); console.log(c.m(), c.y);
class D extends A { constructor() { return { z: 1 }; } }
console.log(JSON.stringify(new D()));
class E extends A { constructor() { } }
try { new E(); } catch (e) { console.log(e.constructor.name, e.message); }
class F extends A { constructor() { this.q = 1; super(1); } }
try { new F(); } catch (e) { console.log(e.constructor.name, e.message); }
class G { constructor() { this.arrow = () => this; } }
const g = new G(); console.log(g.arrow() === g);
class H extends A { constructor() { const f = () => super(9); f(); console.log("nt", new.target === H, this.a); } }
new H();
class I extends A { constructor(...r) { super(...r); } }
console.log(new I(5).a);
try { A(); } catch (e) { console.log(e.message); }
class J extends Array { constructor() { super(3); this.fill(0); } }
console.log(new J().length);
