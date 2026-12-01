function a() { arguments[0] = "z"; return [arguments[0], arguments.length, Object.keys(arguments).join()].join(" "); }
console.log(a());
function b(x) { arguments[3] = "w"; return [arguments.length, arguments[3], Array.prototype.slice.call(arguments).length, JSON.stringify(Array.from(arguments))].join(" "); }
console.log(b(1));
function c(x, y) { arguments.length = 1; return [arguments.length, Array.prototype.join.call(arguments, "+"), arguments[1]].join(" "); }
console.log(c(1, 2));
function d() { arguments.length = 3; return [arguments.length, JSON.stringify(Array.from(arguments))].join(" "); }
console.log(d(7));
function e() { arguments.push = Array.prototype.push; arguments.push(5); return [arguments.length, arguments[0]].join(" "); }
console.log(e());
function f() { delete arguments.length; return [arguments.length, Array.prototype.slice.call(arguments).length, arguments[0]].join(" "); }
console.log(f(1, 2));
function g() { var r = []; for (var x of arguments) r.push(x); arguments[2] = 9; for (var x of arguments) r.push(x); return r.join(","); }
console.log(g(1, 2));
