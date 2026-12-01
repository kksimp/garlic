function a() { let x = 1; for (const x of [x]) {} }
try { a(); console.log("no throw"); } catch (e) { console.log(e.name); }
function b() { let x = 1; for (const x in {a: x}) {} }
try { b(); console.log("no throw"); } catch (e) { console.log(e.name); }
let y = 'outside'; var pe;
for (let [y] of [['in', pe = function () { typeof y; }]]) ;
try { pe(); console.log("no throw"); } catch (e) { console.log(e.name); }
let f = 123;
{
  function f() {}
}
console.log(f);
