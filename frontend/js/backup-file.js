/* The downloaded backup file (V20.29): one locked file, written by the page and read by the page and by
   scripts/portal-backup.mjs. The password is turned into a key with PBKDF2-SHA-256; every part is locked with
   AES-256-GCM, numbered, and the last one is marked, so a changed, missing or swapped part is always noticed.
   Layout: "AHPORTALBACKUP1\n", salt (16), rounds (4), number start (4), then parts: length (4) + locked bytes. A part
   holds the length of its heading (4), the heading (JSON) and the contents. */
(function (root) {
  'use strict';
  var MAGIC = 'AHPORTALBACKUP1\n', HEAD = 40, ROUNDS = 600000, MOST = 256 * 1024 * 1024, sub = root.crypto.subtle, enc = new TextEncoder(), dec = new TextDecoder();
  async function key(password, salt, rounds) {
    var raw = await sub.importKey('raw', enc.encode(String(password).normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return sub.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: rounds }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  function lock(head, n, last) { var iv = new Uint8Array(12), aad = new Uint8Array(HEAD + 1); iv.set(head.subarray(36, 40)); new DataView(iv.buffer).setUint32(8, n); aad.set(head); aad[HEAD] = last ? 1 : 0; return { name: 'AES-GCM', iv: iv, additionalData: aad }; }
  async function sha(bytes) { return Array.from(new Uint8Array(await sub.digest('SHA-256', bytes)), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
  async function through(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }

  async function writer(password) {
    var head = new Uint8Array(HEAD), v = new DataView(head.buffer), n = 0; head.set(enc.encode(MAGIC)); root.crypto.getRandomValues(head.subarray(16, 32)); v.setUint32(32, ROUNDS); root.crypto.getRandomValues(head.subarray(36, 40));
    var k = await key(password, head.slice(16, 32), ROUNDS), out = [head];
    return {
      add: async function (info, body, last) {
        body = body || new Uint8Array(0); var h = Object.assign({}, info);
        if (info.kind === 'rows' && typeof CompressionStream !== 'undefined') { body = await through(body, new CompressionStream('gzip')); h.packed = 1; }
        var t = enc.encode(JSON.stringify(h)), plain = new Uint8Array(4 + t.length + body.length); new DataView(plain.buffer).setUint32(0, t.length); plain.set(t, 4); plain.set(body, 4 + t.length);
        var at = n++, shut = new Uint8Array(await sub.encrypt(lock(head, at, last), k, plain)), len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, shut.length); out.push(len, shut);
      },
      done: function () { return new Blob(out, { type: 'application/octet-stream' }); }
    };
  }

  // Opens the file part by part and calls each(heading, contents). Every fingerprint is compared; the answer is the closing summary.
  async function read(blob, password, each) {
    var take = async function (a, b) { return new Uint8Array(await blob.slice(a, b).arrayBuffer()); }, head = await take(0, HEAD);
    if (head.length < HEAD || dec.decode(head.subarray(0, 16)) !== MAGIC) throw new Error('This is not a Student Hub backup file.');
    var rounds = new DataView(head.buffer).getUint32(32); if (rounds < 100000 || rounds > 5000000) throw new Error('This backup file is damaged.');
    var k = await key(password, head.slice(16, 32), rounds), at = HEAD, n = 0, rows = 0, files = 0, first = null;
    for (;;) {
      var l = await take(at, at + 4); if (l.length < 4) throw new Error('This backup file is incomplete. The end is missing.');
      var size = new DataView(l.buffer).getUint32(0), end = at + 4 + size, last = end >= blob.size; if (size > MOST || end > blob.size) throw new Error('This backup file is incomplete. The end is missing.');
      var plain; try { plain = new Uint8Array(await sub.decrypt(lock(head, n, last), k, await take(at + 4, end))); } catch (_) { throw new Error(n ? 'This backup file is damaged or incomplete.' : 'That password does not open this file.'); }
      var hl = new DataView(plain.buffer).getUint32(0), h = JSON.parse(dec.decode(plain.subarray(4, 4 + hl))), body = plain.slice(4 + hl);
      if (h.packed) body = await through(body, new DecompressionStream('gzip'));
      if (h.sha && await sha(body) !== h.sha) throw new Error('Part of this backup does not match its fingerprint.');
      if (h.kind === 'start') first = h; if (h.kind === 'rows') rows++; if (h.kind === 'file') files++;
      if (each) await each(h, body);
      at = end; n++;
      if (last) { if (h.kind !== 'end' || !first || h.rows !== rows || h.files !== files || rows !== first.chunks.length) throw new Error('This backup file is incomplete.'); return { start: first, end: h, parts: rows, files: files }; }
    }
  }
  root.AHBackupFile = { writer: writer, read: read, sha: sha };
})(typeof window === 'undefined' ? globalThis : window);
