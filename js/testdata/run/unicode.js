// String.prototype.normalize and Intl.Segmenter on std.unicode (UAX #15, UAX #29).
const e = "é";
console.log(e.length, e.normalize().length, e.normalize("NFC") === "é", "é".normalize("NFD").length);
console.log("ﬁ".normalize("NFKC"), "①".normalize("NFKD"), "ẛ̣".normalize("NFKC").length);
console.log("é".normalize() === "é".normalize(undefined));
try { "a".normalize("nfc"); } catch (x) { console.log(x.name); }
const g = new Intl.Segmenter("en", { granularity: "grapheme" });
console.log([...g.segment("\u{1F1EF}\u{1F1F5}")].length, [...g.segment("\u{1F468}‍\u{1F469}‍\u{1F467}")].length);
console.log([...g.segment("क्षि")].length, [...g.segment("\r\nab")].map(s => s.index).join(","));
const w = new Intl.Segmenter("en", { granularity: "word" });
console.log([...w.segment("I can't go.")].map(s => (s.isWordLike ? "+" : "-") + s.segment).join("|"));
console.log([...w.segment("3.14, a_b!")].map(s => (s.isWordLike ? "+" : "-") + s.segment).join("|"));
