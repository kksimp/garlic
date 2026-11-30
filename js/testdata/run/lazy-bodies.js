// Bodies skipped by the lazy parse (syntax.parse_lazy) and parsed on their
// first call: the results match a full parse.
var out = [];
var x = 1;
function slash(a, b = 2) { var v = a + b; return v / 2 / 1; }
function regex() { if (x) /re}/.test("re}"); return `t${ {a: 1}.a }u${`n${2}`}`; }
const arrow = (p) => { let q = p * 2; return { q, r: q / 2 }; };
class C {
  #p = 1;
  constructor(v) { this.v = v; }
  get p() { return this.#p; }
  static s() { return "s"; }
  m() { return () => this.v; }
}
class D extends C {
  constructor() { super(5); }
  m() { return super.m()() + 1; }
}
function* gen() { yield 1; yield* [2, 3]; }
async function later() { await null; return 7; }
function bad() { return 1 +; }
function counter() { var k = 10; return function () { return k++; }; }
function strict() { "use strict"; return this === undefined; }
function sloppy() { return this === undefined; }
function outer() { var hidden = "outer"; function inner() { return hidden; } return inner(); }
var c = counter();
c();
out.push(slash(4), regex(), arrow(3).r, new D().m(), new C(2).p, C.s(), [...gen()].join(), c());
console.log(out.join(" "));
later().then(function (v) { console.log("later", v); });
try { bad(); } catch (e) { console.log(e.name, e.message); }
console.log(slash.toString(), slash.length, slash.name);
console.log(strict(), sloppy(), outer());
(function () { var once = "called at once"; console.log(once); })();
[1, 2].forEach(function (n) { console.log("each", n); });
