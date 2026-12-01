// JSON.parse fast paths: plain strings and integers, escapes, surrogate
// pairs, words and errors.
var t = '{"a":1,"b":-0,"c":123456789012345,"d":1234567890123456789,"e":1.5e3,"f":-12,"g":0,"h":[true,false,null],"s":"plain é","x":"q\\"u\\\\o\\/\\b\\f\\n\\r\\t","u":"\\u00e9\\ud83d\\ude00 end","m":"a\\u0041b"}';
var o = JSON.parse(t);
console.log(Object.is(o.b, -0), o.c, o.d, o.e, o.f, o.g, JSON.stringify(o.h));
console.log(JSON.stringify(o.s), JSON.stringify(o.x), o.u.length, o.u.codePointAt(1), o.u.length, o.m);
console.log(JSON.parse(" [ 1 , 2.25 , -3e-2 , \"\" ] ").join("|"), JSON.parse("0"), JSON.parse("-7"), JSON.parse('"\\u2028"').length);
["01", "1.", "-", "tru", "nul", "\"abc", "\"a\u0001b\"", "\"\\x\"", "[1,]", "{\"a\" 1}", "1 2", "+1", ".5", "\"\\u12\""].forEach(function (s) {
  try { JSON.parse(s); console.log("ok", s); } catch (e) { console.log(e.constructor.name); }
});
console.log(JSON.parse('{"a":{"b":[1,{"c":"d"}]}}', function (k, v) { return typeof v === "number" ? v + 1 : v; }).a.b[0]);
