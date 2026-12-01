// Tagged templates compiled to bytecode: the strings array per site, `this`
// of a member tag, raw and cooked strings, and errors.
function tag(strings, ...vals) {
  return strings.length + ":" + strings.join("|") + ":" + vals.join(",") + ":" + strings.raw.join("|");
}
console.log(tag`a${1}b${2}c`, tag``, tag`${"x"}`);
var seen = [];
function site() { return (function (s) { return s; })`same${0}`; }
var first = site();
for (var i = 0; i < 3; i++) seen.push(site() === first);
console.log(seen.join(), Array.isArray(first), first.raw[0]);
function make() { return function () { return ((s) => s)`per closure`; }; }
console.log(make()() === make()());
var obj = {
  name: "obj",
  t(s, v) { return this.name + s[0] + v; },
};
console.log(obj.t`<${5}>`, obj["t"]`[${6}]`);
console.log(String.raw`a\nb${1}A`, ((s) => s[0] === undefined && s.raw[0])`\unicode`);
try { var notfn = 3; notfn`x`; } catch (e) { console.log(e.constructor.name); }
function* g() { var r = yield 1; yield tag`in gen ${r}`; }
var it = g(); it.next(); console.log(it.next(42).value);
console.log(tag`outer ${tag`inner ${1}`} end`);
var count = 0;
function side() { count++; return count; }
console.log(tag`${side()} ${side()}`, count);
