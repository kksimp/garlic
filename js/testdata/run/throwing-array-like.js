var al = { length: 2, 0: 0, get 1() { throw new Error("x"); } };
try { Array.from(al); } catch (e) { console.log("caught", e.message); }
try { new Uint8Array({ length: Symbol("1") }); console.log("no"); } catch (e) { console.log("caught", e.name); }
