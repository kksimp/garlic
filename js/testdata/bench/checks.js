// The loop shapes of bot-check scripts: a string hashed with charCodeAt and
// bit operators, a switch over small integers, integer-keyed arrays and a
// typed array.
function hash(s) {
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h * 16777619) >>> 0;
    h = (h << 5 | h >>> 27) >>> 0;
  }
  return h;
}
function machine(code) {
  var stack = [], pc = 0, acc = 0;
  while (pc < code.length) {
    var op = code[pc++];
    switch (op) {
      case 0: stack.push(code[pc++]); break;
      case 1: stack.push(stack.pop() + stack.pop()); break;
      case 2: stack.push(stack.pop() ^ stack.pop()); break;
      case 3: acc = (acc + stack.pop()) & 0xffff; break;
      case 4: stack.push(stack[stack.length - 1]); break;
      default: acc = -1;
    }
  }
  return acc;
}
var text = "";
for (var i = 0; i < 200; i++) text += String.fromCharCode(33 + (i * 7) % 90);
var h = 0;
for (var r = 0; r < 100; r++) h = (h + hash(text + r)) >>> 0;
var code = [];
for (var k = 0; k < 3000; k++) code.push(0, k & 255, 4, 2, 0, 3, 1, 3);
var m = 0;
for (var r2 = 0; r2 < 10; r2++) m += machine(code);
var u8 = new Uint8Array(4096);
for (var j = 0; j < 4096; j++) u8[j] = (j * 31) & 255;
var t = 0;
for (var p = 0; p < 20; p++) for (var q = 0; q < 4096; q++) t = (t + u8[q] * q) | 0;
console.log(h, m, t);
