const p = new Proxy([], {});
console.log(Array.isArray([]), Array.isArray({}), Array.isArray(), Array.isArray(p), Array.isArray("a"));
const s = new String("box");
console.log("str".toString(), s.toString(), s.valueOf(), typeof s.valueOf(), String.prototype.toString.call("x"));
try { String.prototype.toString.call(5); } catch (e) { console.log(e.constructor.name); }
const o = { a: 1, [Symbol.iterator]: 2 };
const child = Object.create(o); child.b = 2;
console.log(o.hasOwnProperty("a"), o.hasOwnProperty("b"), child.hasOwnProperty("a"), child.hasOwnProperty("b"));
console.log(o.hasOwnProperty(Symbol.iterator), [5].hasOwnProperty(0), [5].hasOwnProperty("0"), [5].hasOwnProperty("length"));
console.log("ab".hasOwnProperty(1), "ab".hasOwnProperty("length"), Object.prototype.hasOwnProperty.call(child, "b"));
function F() {} console.log(F.hasOwnProperty("prototype"), F.hasOwnProperty("name"), o.hasOwnProperty());
const px = new Proxy({ q: 1 }, { getOwnPropertyDescriptor(t, k) { return Reflect.getOwnPropertyDescriptor(t, k); } });
console.log(px.hasOwnProperty("q"), px.hasOwnProperty("z"));
let h = 0; const t = "hash me"; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; console.log(h, "é".charCodeAt(0), "x".charCodeAt(5));
