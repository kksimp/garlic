// `delete` through an optional chain that stops short is true (§13.5.1.2);
// GitHub's router does `delete l?.[id]` with no embedded data.
var l;
var o = { a: { b: 1 } };
console.log(delete l?.[1]);
console.log(delete l?.x);
console.log(delete o?.a?.b, JSON.stringify(o));
console.log(delete l?.[1]?.[2]);
console.log(delete o.missing?.x);
// A private method's name is "#name" (§10.2.9), not the engine's key.
class C {
  #w() { return 1; }
  static #s() {}
  names() { return [this.#w.name, C.#s.name]; }
}
console.log(new C().names().join(" "));
