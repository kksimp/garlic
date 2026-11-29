// crypto.subtle secret keys: AES-GCM encrypt/decrypt, HMAC sign/verify (raw keys).
const hex = buf => Array.from(new Uint8Array(buf)).map(x => x.toString(16).padStart(2, "0")).join("");
const te = new TextEncoder();
(async () => {
  const zero = new Uint8Array(16);
  const k = await crypto.subtle.importKey("raw", zero, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  console.log(Object.prototype.toString.call(k), k.type, k.extractable, k.algorithm.name, k.algorithm.length, k.usages.join(","));
  // SP 800-38D test case 2.
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, k, zero);
  console.log("gcm", c instanceof ArrayBuffer, hex(c));
  const p = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, k, c);
  console.log("back", hex(p));
  const bad = new Uint8Array(c); bad[0] ^= 1;
  try { await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(12) }, k, bad); } catch (e) { console.log("tamper", e.name); }
  const msg = te.encode("hello, world");
  const k2 = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ad = te.encode("header");
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ad }, k2, msg);
  console.log("sealed", sealed.byteLength, new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: ad }, k2, sealed)));
  console.log("export", (await crypto.subtle.exportKey("raw", k2)).byteLength);
  try { await crypto.subtle.exportKey("raw", k); } catch (e) { console.log("noexport", e.name); }
  // RFC 4231 test case 2.
  const hk = await crypto.subtle.importKey("raw", te.encode("Jefe"), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const mac = await crypto.subtle.sign("HMAC", hk, te.encode("what do ya want for nothing?"));
  console.log("hmac", hk.algorithm.hash.name, hex(mac));
  console.log("verify", await crypto.subtle.verify("HMAC", hk, mac, te.encode("what do ya want for nothing?")), await crypto.subtle.verify("HMAC", hk, mac, te.encode("x")));
  try { await crypto.subtle.encrypt({ name: "AES-GCM", iv }, hk, msg); } catch (e) { console.log("wrongkey", e.name); }
  try { await crypto.subtle.importKey("raw", zero, { name: "RSA-OAEP" }, false, ["encrypt"]); } catch (e) { console.log("rsa", e.name); }
  try { new CryptoKey(); } catch (e) { console.log("ctor", e.name); }
})();
