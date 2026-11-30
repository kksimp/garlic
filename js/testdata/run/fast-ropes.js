function rnd(v, W) { var J = ""; for (let D = 0; D < W; D++) J += v.charAt(D % v.length); return J; }
const s = rnd("abcdefghij", 30000); console.log(s.length, s.slice(0, 12), s.slice(-5));
function mixed() { let a = ""; for (let i = 0; i < 3000; i++) { a += i; a += "-"; if (i % 1000 == 0) console.log(a.length); } a += {toString() { return "!"; }}; a += null; return a.length + ":" + a.slice(-12); }
console.log(mixed());
function expr() { let s = "x".repeat(3000); const t = (s += "y"); return t.length + " " + s.length + " " + typeof s; }
console.log(expr());
function num() { let n = 1; n += 2; n += "z"; return n; }
console.log(num());
function* g() { let s = "q".repeat(2500); for (let i = 0; i < 3; i++) { s += yield s.length; } return s.length; }
const it = g(); console.log(it.next().value, it.next("ab").value, it.next("c").value, JSON.stringify(it.next("d")));
function thrower() { let s = "w".repeat(4000); try { s += "a"; throw 1; } catch (e) { s += "b"; } return s.slice(-3) + s.length; }
console.log(thrower());
