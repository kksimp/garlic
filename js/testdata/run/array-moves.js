// Arrays built from moved lists: holes, concat, slice, splice, apply.
function f(a, b, c) { return [a, b, c, arguments.length].join("|"); }
function g(a, b) { return a + "/" + b; }
var holey = [1, , 3];
console.log(f.apply(null, holey));
console.log(g.apply(null, holey));
console.log(g.apply(null, [7]));
console.log(f.apply(null));
var c = holey.concat([4, , 6], 7);
console.log(c.length, 1 in c, 4 in c, c.join(","));
var s = c.slice(1, 5);
console.log(s.length, 0 in s, s.join(","));
var d = [1, 2, 3, 4, 5];
var r = d.splice(1, 2, "x");
console.log(r.join(","), d.join(","));
var h = [1, , 3, 4];
var r2 = h.splice(0, 2);
console.log(r2.length, 1 in r2, h.join(","));
var u = [3, 4];
u.unshift(1, 2);
console.log(u.join(","));
console.log([].concat([], []).length, [5].concat(holey).join(","));
console.log(Math.max.apply(Math, [1, 9, 3]));
