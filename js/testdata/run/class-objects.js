class A { constructor(x) { this.x = x; } get g() { return this.x; } set g(v) { this.x = v; } static s() { return "s"; } m() { return 1; } }
class B extends A { constructor() { super(5); } m() { return super.m() + 1; } }
const C = class {};
const D = class Named { who() { return Named.name; } };
console.log(A.length, A.name, B.length, B.name, C.name, D.name, new D().who());
console.log(Object.getOwnPropertyNames(A).join(), Object.getOwnPropertyNames(A.prototype).join());
const d = Object.getOwnPropertyDescriptor(A, "prototype");
console.log(d.writable, d.enumerable, d.configurable);
const e = Object.getOwnPropertyDescriptor(A.prototype, "constructor");
console.log(e.writable, e.enumerable, e.configurable, A.prototype.constructor === A);
const l = Object.getOwnPropertyDescriptor(A, "length");
console.log(l.writable, l.enumerable, l.configurable);
const b = new B(); b.g = 7; console.log(b.g, b.m(), A.s(), b instanceof A);
for (let i = 0; i < 3; i++) { const K = class { constructor(a, b) {} }; console.log(K.length, K.name === "K", Object.keys(K).length); }
class E { static length = 9; static name = "nm"; }
console.log(E.length, E.name);
A.prototype.constructor = 1; console.log(A.prototype.constructor);
class F { static p = 1; static { this.q = this.p + 1; } }
console.log(F.q, Object.getOwnPropertyNames(F).join());
