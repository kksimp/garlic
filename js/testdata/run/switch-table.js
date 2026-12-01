// Runs of case tests that read outer bindings or constants (BC_CASETAB).
var A = 1, B = 2, C = "c", D = 4;
function outer() {
  var E = 5, F = 6;
  function pick(x) {
    switch (x) {
      case A: return "A";
      case B: return "B";
      case "lit": return "lit";
      case C: return "C";
      case 7: return "seven";
      case E: return "E";
      case F: return "F";
      default: return "default";
    }
  }
  return pick;
}
var pick = outer();
console.log([1, 2, "lit", "c", 7, 5, 6, "1", 0, undefined].map(pick).join(","));

function fall(x) {
  var out = [];
  switch (x) {
    case A: out.push("a");
    case B: out.push("b");
    default: out.push("d");
    case D: out.push("4"); break;
    case C: out.push("c");
  }
  return out.join("");
}
console.log(fall(1), fall(2), fall(4), fall("c"), fall(9));

function nan(x) {
  var N = NaN, Z = -0;
  switch (x) { case N: return "nan"; case Z: return "zero"; default: return "none"; }
}
console.log(nan(NaN), nan(0), nan(-0));

function tdz(x) {
  switch (x) {
    case 1: return "one";
    case later: return "later";
  }
  let later = 2;
}
console.log(tdz(1));
try { tdz(2); } catch (e) { console.log(e.constructor.name); }

var hits = 0;
var obj = { get v() { hits++; return 3; } };
function mixed(x) {
  switch (x) {
    case A: return "A";
    case B: return "B";
    case obj.v: return "v";
    case C: return "C";
    case D: return "D";
  }
  return "none";
}
console.log(mixed(1), mixed(3), mixed(4), mixed(9), hits);
