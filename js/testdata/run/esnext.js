// Library additions of ES2022-ES2025 that bundles call.
console.log(Object.groupBy([1, 2, 3, 4, 5], function (x) { return x % 2 ? "odd" : "even"; }));
var byLen = Map.groupBy(["a", "bb", "c", "dd", "eee"], function (s) { return s.length; });
console.log(byLen.get(1), byLen.get(2), byLen.get(3), byLen.size);
console.log(Object.groupBy.length, Map.groupBy.length, Array.fromAsync.length);
console.log("ab".isWellFormed(), "ab".toWellFormed(), typeof String.prototype.toWellFormed);
console.log([1, 2, 3].at(-1), [1, 2, 3, 4].findLast(function (x) { return x % 2; }), [1, 2, 3, 4].findLastIndex(function (x) { return x > 9; }));
console.log([3, 1, 2].toSorted(), [1, 2, 3].toReversed(), [1, 2, 3].toSpliced(1, 1, "x", "y"), [1, 2, 3].with(1, 9));
console.log([[1, [2]], 3].flat(Infinity), [1, 2].flatMap(function (x) { return [x, x * 10]; }));
console.log("abc".at(-1), "a-b-c".replaceAll("-", "+"));
var re = /(?<year>\d{4})-(?<month>\d{2})/d;
var m = re.exec("on 2024-05!");
console.log(re.hasIndices, re.flags, m.index, m.indices[0], m.indices[1], m.indices[2], m.indices.groups.month);
console.log(/(?<=\$)\d+/.exec("cost $42")[0], /a.c/s.dotAll, /x/y.sticky, /x/i.ignoreCase, /x/m.multiline);
console.log(new RegExp(/ab/g).flags, new RegExp(/ab/g, "i").flags, new RegExp(/ab/g).source);
try { new RegExp("a", "gg"); } catch (e) { console.log(e.name, e.message); }
var loc = new Intl.Locale("en-latn-us-u-ca-gregory-hc-h12");
console.log(loc.language, loc.script, loc.region, loc.baseName, loc.calendar, loc.hourCycle, String(loc));
console.log(String(new Intl.Locale("en").maximize()), String(new Intl.Locale("en-Latn-US").minimize()));
var err = new Error("outer", { cause: "inner" });
console.log(err.cause, new AggregateError([1], "agg").errors);
console.log(typeof globalThis, typeof queueMicrotask, typeof structuredClone);
var wr = new WeakRef({ v: 1 });
console.log(wr.deref().v, typeof FinalizationRegistry);
var pr = Promise.withResolvers();
pr.resolve("resolved");
Promise.allSettled([Promise.resolve(1), Promise.reject(new Error("no"))]).then(function (rs) {
  console.log(rs.map(function (r) { return r.status; }));
  return Promise.any([Promise.reject(1), Promise.resolve("any")]);
}).then(function (v) {
  console.log(v);
  return pr.promise;
}).then(function (v) {
  console.log(v);
  return Array.fromAsync([1, Promise.resolve(2), 3], function (x) { return x * 2; });
}).then(function (xs) {
  console.log(xs);
  async function* gen() { yield "g1"; yield "g2"; }
  return Array.fromAsync(gen());
}).then(function (xs) {
  console.log(xs);
  return Array.fromAsync({ length: 2, 0: "a", 1: Promise.resolve("b") });
}).then(function (xs) {
  console.log(xs);
});
queueMicrotask(function () { console.log("microtask"); });
