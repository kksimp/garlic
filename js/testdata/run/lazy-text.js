// A lazily parsed body keeps its functions' source text as a place in the
// script's source (syntax.SrcText): toString after non-ASCII text, in
// functions nested in a skipped body, and in classes.
var s = "héllo ünïcode ☃ 𝒳";
function outer(a) {
  // ☃ a comment with wide characters 𝒳
  function inner(b) { return b + "é"; }
  var arrow = (x) => x * 2;
  class K { m() { return "ü"; } }
  return [inner.toString(), arrow.toString(), K.toString(), K.prototype.m.toString(), inner(a)];
}
var later = function () { return "ẞ " + s; };
console.log(outer.toString());
console.log(outer("x").join("\n"));
console.log(later.toString(), later());
