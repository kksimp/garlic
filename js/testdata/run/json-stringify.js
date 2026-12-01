// JSON.stringify written into one buffer: nesting, omitted members, gaps,
// replacers, toJSON, escapes and errors.
var o = { a: 1, b: "two", c: [1, "x", null, undefined, function () {}, { d: true }], e: undefined, f: function () {}, g: { h: [] , i: {} }, j: "q\"u\\o\nte\u0001", k: NaN, l: -0 };
console.log(JSON.stringify(o));
console.log(JSON.stringify(o, null, 2));
console.log(JSON.stringify(o, null, "--"));
console.log(JSON.stringify(o, ["a", "g", "h"]));
console.log(JSON.stringify(o, function (k, v) { return typeof v === "number" ? v * 10 : v; }));
console.log(JSON.stringify({ x: { toJSON(k) { return "key:" + k; } }, y: new Date(0) }));
console.log(JSON.stringify([undefined, function () {}]), JSON.stringify(undefined), JSON.stringify(function () {}));
console.log(JSON.stringify({ u: undefined }), JSON.stringify({ u: undefined }, null, 2), JSON.stringify([], null, 2), JSON.stringify({}, null, 2));
console.log(JSON.stringify({ a: { u: undefined, b: 1, v: undefined } }, null, 1));
console.log(JSON.stringify("é ☃  "), JSON.stringify([new String("s"), new Number(3), new Boolean(false)]));
var c = {}; c.self = c;
try { JSON.stringify(c); } catch (e) { console.log(e.constructor.name); }
try { JSON.stringify({ n: 1n }); } catch (e) { console.log(e.constructor.name); }
var big = []; for (var i = 0; i < 50; i++) big.push({ id: i, tags: ["t" + i, i % 2 === 0], nested: { deep: { deeper: [i, i * 2] } } });
var t = JSON.stringify(big); console.log(t.length, t.slice(0, 80), JSON.parse(t)[49].nested.deep.deeper[1]);
