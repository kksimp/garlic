function inner() { return arguments.length + ":" + Array.prototype.join.call(arguments, ","); }
function restIn(...xs) { return xs.join("+"); }
function outer(a, b = inner(7, 8, 9), c = restIn(4, 5)) {
  return [arguments.length, a, b, c, Array.from(arguments).join("|")].join(" ");
}
console.log(outer(1));
console.log(outer(1, undefined, undefined, 99));
function tail(a, ...rest) { var x = restIn(a, a); return rest.length + " " + rest.join(",") + " " + x; }
console.log(tail(1, 2, 3));
console.log(tail(1));
console.log(tail.call(null, 5, 6), tail.apply(null, [7, 8, 9]));
function ar() { arguments[0] = "z"; return arguments[0] + arguments.length; }
console.log(ar("a", "b"), ar("q"));
function Ctor(...p) { this.p = p.join(); this.n = arguments.length; }
var o = new Ctor(1, 2); console.log(o.p, o.n);
function rec(n, ...r) { return n == 0 ? r.length : rec(n - 1, ...r, n); }
console.log(rec(5));
