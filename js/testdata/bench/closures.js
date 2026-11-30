// Closure variables: counters made by a factory and called in a loop.
function counter() {
  let n = 0;
  return function (d) { n += d; return n; };
}
function run() {
  const cs = [];
  for (let i = 0; i < 10; i++) cs.push(counter());
  let t = 0;
  for (let k = 0; k < 20000; k++) {
    for (let j = 0; j < cs.length; j++) t = cs[j](j) % 100000;
  }
  const arr = [];
  for (let i = 0; i < 20000; i++) arr.push(i);
  const m = arr.map(function (x) { return x * 2; }).filter((x) => x % 3 === 0);
  return t + m.length;
}
console.log(run());
