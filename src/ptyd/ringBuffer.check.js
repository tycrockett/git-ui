// node src/ptyd/ringBuffer.check.js
const assert = require("assert");
const { RingBuffer } = require("./ringBuffer");

const r = new RingBuffer();
r.push("old");
r.push("a\x1b[3Jnew");
r.push("tail");
assert.strictEqual(r.getAll(), "\x1b[3Jnewtail");
assert.strictEqual(r.byteLength, Buffer.byteLength("\x1b[3Jnewtail"));

r.push("x\x1bcreset");
assert.strictEqual(r.getAll(), "\x1bcreset");
console.log("ok");
