class A { m(x) { return "A" + x + this.v; } get g() { return "g" + this.v; } static s() { return "S"; } [Symbol.iterator]() { return [1][Symbol.iterator](); } }
class B extends A { constructor() { super(); this.v = 1; } m(x) { return super.m(x) + super.g + super["m"](2) + (() => super.m(3))(); } static s() { return super.s() + "!"; } it() { return [...super[Symbol.iterator].call(this)]; } }
const b = new B(); console.log(b.m(0), B.s(), b.it());
const o = { __proto__: { hi() { return "proto" + this.n; } }, n: 5, hi() { return super.hi() + "?"; } };
console.log(o.hi());
class D extends A { constructor() { try { super.m(1); } catch (e) { console.log(e.constructor.name); } super(); } }
new D();
function* g(x = y, y) { }
try { g(); console.log("no error"); } catch (e) { console.log(e.constructor.name); }
class C { *m(x = y, y) {} }
try { new C().m(); console.log("no error"); } catch (e) { console.log(e.constructor.name); }
function f(a, b = a + 1, c = b * 2) { return [a, b, c].join(); }
console.log(f(1), f(1, 5), f(1, undefined, 0));
function h(a = 1, b) { return a + b; } console.log(h(undefined, 2));
