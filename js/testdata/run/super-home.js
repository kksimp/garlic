const base = { hi() { return "base hi " + this.n; } };
const obj = { __proto__: base, n: 1, hi() { return "obj>" + super.hi(); }, later() { return [1].map(() => super.hi()).join(); } };
console.log(obj.hi(), obj.later());
const other = { __proto__: { hi() { return "other proto"; } }, n: 2, hi: obj.hi };
console.log(other.hi());
class A { who() { return "A" + this.k; } static s() { return "sA"; } }
class B extends A {
  constructor() { super(); this.k = 7; }
  who() { return "B>" + super.who(); }
  arrow() { const f = () => () => super.who(); return f()(); }
  static s() { return "sB>" + super.s(); }
  get g() { return "get>" + super.who(); }
}
const b = new B();
console.log(b.who(), b.arrow(), B.s(), b.g);
class C extends B { who() { return "C>" + super.who(); } }
console.log(new C().who());
function plain() { return typeof this; }
console.log(plain.call(5), obj.hi.call({ n: 9 }));
String.prototype.kind = function () { return typeof this + ":" + (this instanceof String) + ":" + this.length; };
Number.prototype.strictKind = function () { "use strict"; return typeof this; };
console.log("abc".kind(), (5).strictKind(), [1, 2].map(function () { return typeof this; }, 3).join());
