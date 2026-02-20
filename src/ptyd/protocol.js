/**
 * Length-prefixed JSON wire protocol for grove-ptyd.
 *
 * Each message on the wire is:
 *   [4-byte BE uint32 length][JSON payload of that length]
 *
 * This handles partial reads and multiple messages in a single chunk.
 */

function encode(msg) {
  const json = JSON.stringify(msg);
  const payload = Buffer.from(json, "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32BE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

function createParser(onMessage) {
  let buffer = Buffer.alloc(0);

  return function feed(chunk) {
    buffer = Buffer.concat([buffer, chunk]);

    while (buffer.length >= 4) {
      const len = buffer.readUInt32BE(0);
      if (buffer.length < 4 + len) break; // wait for more data

      const json = buffer.slice(4, 4 + len).toString("utf8");
      buffer = buffer.slice(4 + len);

      try {
        onMessage(JSON.parse(json));
      } catch {
        // malformed JSON — skip
      }
    }
  };
}

module.exports = { encode, createParser };
