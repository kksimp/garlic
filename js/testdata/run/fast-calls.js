// Compiled calls of Function.prototype.call and apply, loose equality and
// string comparison fast paths, typeof, for-in and Object.keys orders.
"use strict";
function who(a, b) { return [this === undefined ? "undef" : typeof this, a, b, arguments.length].join(","); }
function sloppy(a) { return this === globalThis ? "global" : typeof this; }
var o = { tag: "o" };
console.log(who.call(o, 1, 2), who.call(), who.call(o), who.call(null, 1, 2, 3));
console.log(sloppy.call(null), sloppy.call(undefined), sloppy.call(5), sloppy.call(o));
console.log(who.apply(o, [1, 2]), who.apply(o), who.apply(o, null), who.apply(o, [1, , 3]));
function args() { return arguments.length + ":" + Array.prototype.slice.call(arguments).join("|"); }
console.log(args.apply(null, [1, 2, 3]), args.call(null), args.apply(null, (function () { return arguments; })(4, 5)));
function rest(a, ...r) { return a + "/" + r.length; }
console.log(rest.call(o, 1, 2, 3), rest.apply(o, [1, 2]));
function thrower(x) { if (x) throw new Error("boom " + x); return "ok"; }
try { thrower.call(o, 7); } catch (e) { console.log(e.message); }
console.log(thrower.call(o, 0));
function* gen() { yield 1; yield 2; }
console.log([...gen.call(o)].join());
class K { constructor() { this.k = 1; } }
try { K.call(o); } catch (e) { console.log(e.constructor.name); }
var bound = who.bind(o, "b");
console.log(bound.call(null, "c"), Math.max.call(null, 3, 9), Math.max.apply(null, [4, 8]));
function depth(n) { return n === 0 ? 0 : 1 + depth.call(null, n - 1); }
console.log(depth(500));
function fact(n) { return n <= 1 ? 1 : n * fact.apply(this, [n - 1]); }
console.log(fact(10));
var vals = [null, undefined, 0, 1, "", "1", "a", true, false, o, [], NaN];
var eq = [];
for (var i = 0; i < vals.length; i++)
  for (var j = 0; j < vals.length; j++)
    eq.push((vals[i] == vals[j] ? 1 : 0) + "" + (vals[i] != vals[j] ? 1 : 0));
console.log(eq.join(" "));
var cmp = [];
var ss = ["a", "b", "ab", "", "B", "10", "9"];
for (var i = 0; i < ss.length; i++)
  for (var j = 0; j < ss.length; j++)
    cmp.push([ss[i] < ss[j], ss[i] > ss[j], ss[i] <= ss[j], ss[i] >= ss[j]].map(Number).join(""));
console.log(cmp.join(" "));
console.log(typeof 1, typeof "s", typeof null, typeof undefined, typeof {}, typeof who, typeof Symbol(), typeof 1n, typeof true);
function P() { this.a = 1; this[2] = "two"; this.b = 2; this[0] = "zero"; }
P.prototype.inherited = 3;
Object.defineProperty(P.prototype, "hidden", { value: 4, enumerable: false });
var p = new P();
Object.defineProperty(p, "own_hidden", { value: 5, enumerable: false });
var ks = [];
for (var k in p) ks.push(k);
console.log(ks.join(), Object.keys(p).join());
var shadow = Object.create({ x: 1, y: 2 });
Object.defineProperty(shadow, "x", { value: 9, enumerable: false });
var ks2 = [];
for (var k in shadow) ks2.push(k);
console.log(ks2.join());
var arr = [5, , 7];
arr.extra = 1;
var ks3 = [];
for (var k in arr) ks3.push(k);
console.log(ks3.join(), Object.keys(arr).join(), Object.keys("hey").join());
console.log([1, 2].concat([3, [4]], 5, [, 6]).length);
