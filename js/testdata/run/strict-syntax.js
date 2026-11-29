"use strict";
// Constructs that bundles use in strict code and that are valid there.
var a, b;
({ __proto__: a, __proto__: b } = { __proto__: 7 });
console.log(a === b);
var o = { eval: 1, arguments: 2, let: 3, static: 4, yield: 5, await: 6, async: 7, get: 8, set: 9, of: 10, package: 11 };
console.log(o.eval + o.arguments, o.let, o.static, o.yield, o.await, o.async, o.get, o.set, o.of, o.package);
var { eval: e1, arguments: a1 = arguments_default() } = { eval: "e" };
function arguments_default() { return "dflt"; }
console.log(e1, a1);
var async = 1, of = 2, get = 3, set = 4, from = 5, as = 6, target = 7, meta = 8, accessor = 9;
console.log(async + of + get + set + from + as + target + meta + accessor);
for (var of2 of [1]) console.log("of", of2);
console.log(`\0`.length, `a${1}b`, "\0".length, /(a)\1/.test("aa"), /[\0]/.test("\0"), /\0/.source);
{
  function inBlock() { return "block"; }
  console.log(inBlock());
}
if (true) { function inIf() { return "if"; } console.log(inIf()); }
var del = { x: 1 };
console.log(delete (del.x), delete del["y"], delete (((del)).z));
class K {
  static constructor() { return "static method named constructor"; }
  static prototype2 = 1;
  "constructor"() { this.made = true; }
  static static() { return "static static"; }
  get static() { return "get static"; }
  static async *gen() { yield 1; }
  static { K.init = "block"; }
  #priv = 1;
  static has(x) { return #priv in x; }
  async = 1;
  get = 2;
  set = 3;
  static = 4;
  ["constructor2"] = 5;
}
console.log(K.constructor(), new K().made, K.static(), new K().static, K.init, K.has(new K()), K.has({}));
var k = new K();
console.log(k.async, k.get, k.set, k.constructor2);
var obj2 = { async *[Symbol.iterator]() { yield 1; }, get [`x`]() { return "gx"; }, async() { return "m"; }, get() { return "g"; }, set() { return "s"; } };
console.log(obj2.x, obj2.async(), obj2.get(), obj2.set());
try { null.x; } catch { console.log("optional catch"); }
var f = function eval2(...args) { return args.length; };
console.log(f(1, 2));
label: for (;;) { break label; }
console.log(typeof globalThis, function () { return (() => new.target)(); }());
console.log(0.5, 0e1, 0, 0n, 0x1f, 0o17, 0b11, 1_000_000, .5e1);
var arrow = async (x) => x;
var arrow2 = async x => x;
console.log(typeof arrow, typeof arrow2);
var yieldish = { yield() { return "y"; } };
console.log(yieldish.yield());
x: { break x; }
console.log("done");
