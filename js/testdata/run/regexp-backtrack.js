var cases = [
  [/(?<=\$)\d+(\.\d+)?/g, "cost $12.50 and $3, not 7"],
  [/(\w)\1+/g, "aa bbb cd eeee"],
  [/(?=ab)a|b(?!c)/g, "abc ab bd bc"],
  [/(?<!\w)foo(?=bar)/gi, "FOObar xfoobar foobar"],
  [/(a*)*b(?=c)/g, "aaabc aab b bc"],
  [/\b(\w+)\s+\1\b/gi, "the the cat Cat sat sat"],
  [/(?<y>\d{4})-(?<m>\d\d)(?=-)/g, "2024-05-01 1999-12"],
  [/[^\s,]+(?=,)/g, "a, b c,d,"],
  [/(?:x|)(?=y)/g, "xy y z"],
  [/k(?=e)/iu, "Ke"],
  [/é(?=t)/i, "Été été"],
  [/(?!a)\w/g, "abcab"],
  [/(?:(?=(\w))\1)+$/, "abc"],
  [/(\d)(?:(?!\1).)*\1/g, "1231 45x4 7"],
  [/.(?<=\n.)/g, "a\nb\nc"],
  [/^(?=.*\d)(?=.*[a-z]).{6,}$/m, "abc\npass12\n"],
];
for (var c of cases) {
  var re = c[0], s = c[1], out = [];
  if (re.global) { var m; re.lastIndex = 0; while ((m = re.exec(s))) { out.push(m.index + ":" + JSON.stringify(m)); if (m[0] === "") re.lastIndex++; } }
  else { var m = re.exec(s); out.push(m ? m.index + ":" + JSON.stringify(m) + JSON.stringify(m.groups) : "null"); }
  console.log(re.source, out.join(" "));
}
console.log("a-b_c d".replace(/(?<=[-_ ])(\w)/g, function (x) { return x.toUpperCase(); }));
console.log("x1y22z333".split(/(?<=\d)(?=\D)/));
