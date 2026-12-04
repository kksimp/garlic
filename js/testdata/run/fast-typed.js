// Typed array elements read and written by index in compiled code
// (exec.ail GETELEM/SETELEM): wrapping, out-of-range and odd keys.
function t() {
  var u = new Uint8Array(4), i8 = new Int8Array(2), f = new Float64Array(2), c = new Uint8ClampedArray(2), i32 = new Int32Array(new ArrayBuffer(8), 4, 1);
  u[0] = 257; u[1] = -1; u[2] = 3.7; u[3] = NaN; u[9] = 5;
  i8[0] = 200; i8[1] = -3;
  f[0] = 1.5; f[1] = "2";
  c[0] = 300; c[1] = 1.5;
  i32[0] = -7;
  var s = 0;
  for (var k = 0; k < 4; k++) s += u[k];
  var big = new Uint8Array(3000);
  for (var j = 0; j < big.length; j++) big[j] = j * 7;
  var sum = 0;
  for (var j = 0; j < big.length; j++) sum += big[j];
  var arr = [5, 6, 7, 6];
  return [u.join(), u[9], u[-1], i8.join(), i8[0], f.join(), c.join(), i32[0], s, u[1.5], sum, arr.indexOf(6), arr.indexOf(6, 2), arr.slice(1, 3).join(), arr.slice(-2).join()].join(" ");
}
console.log(t());
