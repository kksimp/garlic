// exec in a loop over a long text that is not ASCII (as Fluent's parser
// reads MDN's messages): each match's index, text and groups, with the
// text switching between two subjects and an astral character before.
const lines = [];
for (let i = 0; i < 300; i++) lines.push(`key-${i} = Valeur ${i} © 😀 ${"é".repeat(i % 7)}`);
const text = lines.join("\n");
const re = /^([a-z]+-\d+) = (.*)$/gmu;
let m, n = 0, last = "";
while ((m = re.exec(text)) !== null) {
  n++;
  last = `${m.index} ${m[1]} ${m[2].length}`;
  if (n === 5) console.log(last, JSON.stringify(m[0]));
}
console.log(n, last);
const other = "x-1 = ünï 😀\ny-2 = b";
re.lastIndex = 0;
console.log(JSON.stringify(re.exec(other)), re.lastIndex);
console.log(JSON.stringify(re.exec(other)), re.lastIndex);
re.lastIndex = text.length - 40;
const tail = re.exec(text);
console.log(tail.index, tail[1], re.lastIndex);
const sticky = /\p{L}+/uy;
sticky.lastIndex = 6;
console.log(JSON.stringify(sticky.exec("ab 😀 éclair")), sticky.lastIndex);
console.log(JSON.stringify("é1 é2 é3 😀4".match(/é(\d)/g)), JSON.stringify([..."é1 é2 😀3".matchAll(/(\d)/g)].map(m => m.index)));
