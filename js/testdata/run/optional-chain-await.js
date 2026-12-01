const o = { x: 1, m(v) { return v + this.x; }, n: null, f(v) { return v * 2; } };
async function a(t) { return (await t)?.x; }
async function b(k) { return o?.[await k]; }
async function c(v) { return o.n?.m(await v); }
async function d(v) { return o?.m(await v); }
async function e(v) { return o.f?.(await v); }
async function f(v) { return o.g?.(await v); }
async function g(t) { return (await t)?.y.z; }
async function h(t) { const r = (await t)?.m?.(await 5); return [r, typeof r]; }
function* gen() { const r = (yield 1)?.x; yield r; return (yield 2)?.m(yield 3); }
(async () => {
  console.log(await a(Promise.resolve(o)), await a(null), await a(undefined));
  console.log(await b("x"), await b("q"), await c(1), await d(2), await e(3), await f(4));
  console.log(await g(null), await g({ y: { z: 7 } }));
  console.log(JSON.stringify(await h(o)), JSON.stringify(await h(null)));
  const it = gen(); it.next();
  console.log(it.next(o).value, it.next().value, it.next({ m(v) { return "m" + v; } }).value, JSON.stringify(it.next(9)));
  const it2 = gen(); it2.next(); console.log(it2.next(null).value, it2.next().value, JSON.stringify(it2.next(undefined)));
})();
