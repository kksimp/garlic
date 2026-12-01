var A = 10, B = 11, C = 12, D = 13, E = 14, F = 15, G = 16, H = 17, I = 18, J = 19, K = 20, L = 21, M = 22;
function f(k) { switch (k) { case 0: return "z"; case A: return "A"; case B: return "B"; case C: return "C"; case D: return "D"; case E: return "E"; case F: return "F"; case G: return "G"; case H: return "H"; case I: return "I"; case J: return "J"; case K: return "K"; case L: return "L"; case M: return "M"; case 10: return "ten"; default: return "-"; } }
var out = [];
for (var r = 0; r < 3; r++) out.push([0, 10, 11, 22, 23, 99].map(f).join(""));
A = 99; out.push([0, 10, 11, 22, 23, 99].map(f).join(""));
M = 0; out.push([0, 10, 11, 22, 23, 99].map(f).join(""));
for (var r = 0; r < 6; r++) { B = r; out.push([0, 1, 2, 10, 11].map(f).join("")); }
function g(t) { var X = t, Y = t + 1; return function (k) { switch (k) { case X: return "x"; case Y: return "y"; case 1: case 2: case 3: case 4: case 5: case 6: case 7: case 8: case 9: case 10: case 11: return "n"; default: return "d"; } }; }
var g1 = g(100), g2 = g(200);
out.push([g1(100), g1(101), g2(100), g2(200), g2(201), g1(5), g2(5), g1(50)].join(""));
console.log(out.join(" "));
function h(k) { switch (k) { case "a": return 1; case "b": return 2; case "c": return 3; case "d": return 4; case 5: return 5; case "f": return 6; case "g": return 7; case "h": return 8; case "i": return 9; case "j": return 10; case "a": return "dup"; case "": return "empty"; case 1: return "one"; default: return 0; } }
console.log(["a", "j", "", "z", 5, "5", 1, 1.0, true, null, new String("a")].map(h).join(","));
