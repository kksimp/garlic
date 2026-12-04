// A pattern is compiled once and shared by every RegExp with the same
// source and flags (regexp.ail `regexp_parts`); lastIndex stays per object.
var re = /^[a-z]+\d{2,}(?:foo|bar)?$/i, n = 0;
for (var i = 0; i < 20000; i++) if (re.test("abc" + (i % 1000) + "FOO")) n++;
console.log(n);
var a = /o/g, b = /o/g;
a.exec("foo");
console.log(a.lastIndex, b.lastIndex, b.exec("xo").index);
console.log(/a/.test("A"), /a/i.test("A"), new RegExp("a", "i").test("A"), new RegExp("a").test("A"));
var made = 0;
for (var i = 0; i < 500; i++) if (new RegExp("(\\d+)-" + (i % 3)).exec("x 12-" + (i % 3))[1] === "12") made++;
console.log(made);
console.log("é1é22é".replace(/\d+/g, "#"), "a1b22".match(/\d+/g).join(), "caféx".search(/x/));
