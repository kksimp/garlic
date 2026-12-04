// Object and array literals, string building, try/catch.
function run() {
  let total = 0;
  for (let i = 0; i < 30000; i++) {
    const o = { a: i, b: [i, i + 1, i + 2], c: { d: "x" + i } };
    total += o.b[2] - o.a + o.c.d.length;
    try {
      if (i % 1000 === 0) throw new Error("e" + i);
    } catch (e) {
      total += e.message.length;
    }
  }
  return total;
}
console.log(run());
