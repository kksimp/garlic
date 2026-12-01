var log = [];
var o = { get a() { log.push("a"); return 1; }, get b() { log.push("b"); return 2; } };
var x = [o.a, o.b, o.a + o.b];
console.log(JSON.stringify(x), log.join(), x.length, Array.isArray(x));
console.log(JSON.stringify([1, , 3]), [1, , 3].length, 1 in [1, , 3], JSON.stringify([...[1, 2], 3]));
function* g() { var r = [yield 1, yield 2, 3]; return r; }
var it = g(); it.next(); it.next("p"); console.log(JSON.stringify(it.next("q").value));
function f(a, b) { return [a, b, [a, [b]]]; }
console.log(JSON.stringify(f(1, "s")), [[]].length, JSON.stringify([[], [[]]]));
var big = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34];
console.log(big.length, big[33]);
var a1 = [1, 2]; a1.push(3); var a2 = [1, 2]; console.log(a1.length, a2.length);
async function h() { return [await 1, await Promise.resolve(2)]; } h().then(v => console.log(JSON.stringify(v)));
