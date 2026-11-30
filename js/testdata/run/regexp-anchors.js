var h = "cache-control: private\r\ncf-ray: abc-IAD\r\nserver: cloudflare";
var re = /^(.*?):[ \t]*([^\r\n]*)$/mg, m;
while ((m = re.exec(h))) console.log(m.index, m[1], m[2]);
var code = "x\n#include <a>\n% run\n";
var p = /(^\s{0,3}[/~\w\d[\]()@-]*[>%$#][ ]?)/mg;
while ((m = p.exec(code))) console.log(m.index, JSON.stringify(m[1]));
var q = /^-|\bb/g; q.lastIndex = 1;
console.log(JSON.stringify(q.exec("a-b")), q.lastIndex);
console.log("a\r\nb".match(/^b$/m) !== null, "ab".replace(/^b/g, "X"));
