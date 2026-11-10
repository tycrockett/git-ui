/**
 * Simple circular buffer that stores the last N bytes of PTY output.
 * Used by the daemon to replay recent output on client reconnection.
 */

const DEFAULT_MAX = 5 * 1024 * 1024; // 5 MB

class RingBuffer {
  constructor(maxBytes = DEFAULT_MAX) {
    this._max = maxBytes;
    this._chunks = [];
    this._totalBytes = 0;
  }

  push(data) {
    const wipe = Math.max(data.lastIndexOf("\x1b[3J"), data.lastIndexOf("\x1bc"));
    // A real terminal already threw away what came before a scrollback wipe, so replaying it only re-runs every redraw.
    if (wipe !== -1) {
      this.clear();
      data = data.slice(wipe);
    }
    const bytes = Buffer.byteLength(data, "utf8");
    this._chunks.push(data);
    this._totalBytes += bytes;

    // Evict oldest chunks until we're under the cap
    while (this._totalBytes > this._max && this._chunks.length > 1) {
      const removed = this._chunks.shift();
      this._totalBytes -= Buffer.byteLength(removed, "utf8");
    }
  }

  getAll() {
    return this._chunks.join("");
  }

  clear() {
    this._chunks = [];
    this._totalBytes = 0;
  }

  get byteLength() {
    return this._totalBytes;
  }
}

module.exports = { RingBuffer };
