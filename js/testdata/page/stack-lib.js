class StackC { constructor() { this.s = new Error("c").stack; } m() { return new Error("m").stack; } }
var stackAnon = function () { return new Error("v").stack; };
function* stackGen() { yield new Error("g").stack; }
async function stackAsync() { return new Error("a").stack; }
