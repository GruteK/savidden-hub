/**
 * AES-128-GCM i ren JavaScript (Apps Script saknar AES). Används bara av Nedis.js för
 * Tuya/Smart Life-API:t, som krypterar alla parametrar och svar med AES-GCM.
 * Bytes hanteras som vanliga arrayer med tal 0-255.
 */

var AES_SBOX_ = (function () {
  var sbox = new Array(256), p = 1, q = 1;
  do {
    p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
    if (q & 0x80) q ^= 0x09;
    var x = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^ ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
    sbox[p] = (x ^ 0x63) & 0xff;
  } while (p !== 1);
  sbox[0] = 0x63;
  return sbox;
})();

function aesXtime_(a) { return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff; }

function aesExpandKey_(key) {
  var w = key.slice(0, 16), rcon = 1;
  for (var i = 16; i < 176; i += 4) {
    var t = w.slice(i - 4, i);
    if (i % 16 === 0) {
      t = [AES_SBOX_[t[1]] ^ rcon, AES_SBOX_[t[2]], AES_SBOX_[t[3]], AES_SBOX_[t[0]]];
      rcon = aesXtime_(rcon);
    }
    for (var j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}

function aesEncryptBlock_(rk, input) {
  var s = input.slice(0, 16), r, c, i;
  for (i = 0; i < 16; i++) s[i] ^= rk[i];
  for (r = 1; r <= 10; r++) {
    var t = new Array(16);
    for (i = 0; i < 16; i++) t[i] = AES_SBOX_[s[(i + 4 * (i % 4)) % 16]]; // SubBytes + ShiftRows
    if (r < 10) {
      for (c = 0; c < 4; c++) {
        var a0 = t[4 * c], a1 = t[4 * c + 1], a2 = t[4 * c + 2], a3 = t[4 * c + 3], x = a0 ^ a1 ^ a2 ^ a3;
        t[4 * c] = a0 ^ x ^ aesXtime_(a0 ^ a1);
        t[4 * c + 1] = a1 ^ x ^ aesXtime_(a1 ^ a2);
        t[4 * c + 2] = a2 ^ x ^ aesXtime_(a2 ^ a3);
        t[4 * c + 3] = a3 ^ x ^ aesXtime_(a3 ^ a0);
      }
    }
    for (i = 0; i < 16; i++) s[i] = t[i] ^ rk[16 * r + i];
  }
  return s;
}

/* GHASH-multiplikation i GF(2^128), bitvis (datamängderna här är små). */
function gcmMul_(x, y) {
  var z = new Array(16).fill(0), v = y.slice(), i, j;
  for (i = 0; i < 128; i++) {
    if ((x[i >> 3] >> (7 - (i & 7))) & 1) for (j = 0; j < 16; j++) z[j] ^= v[j];
    var lsb = v[15] & 1;
    for (j = 15; j > 0; j--) v[j] = ((v[j] >> 1) | ((v[j - 1] & 1) << 7)) & 0xff;
    v[0] >>= 1;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

function gcmCore_(key, nonce, data, encrypt) {
  var rk = aesExpandKey_(key);
  var h = aesEncryptBlock_(rk, new Array(16).fill(0));
  var j0 = nonce.concat([0, 0, 0, 1]);
  var out = new Array(data.length);
  var ctr = j0.slice();
  for (var off = 0; off < data.length; off += 16) {
    for (var k = 15; k >= 12; k--) { ctr[k] = (ctr[k] + 1) & 0xff; if (ctr[k]) break; }
    var ks = aesEncryptBlock_(rk, ctr);
    for (var b = 0; b < 16 && off + b < data.length; b++) out[off + b] = data[off + b] ^ ks[b];
  }
  var cipher = encrypt ? out : data;
  var g = new Array(16).fill(0);
  for (off = 0; off < cipher.length; off += 16) {
    for (b = 0; b < 16; b++) g[b] ^= off + b < cipher.length ? cipher[off + b] : 0;
    g = gcmMul_(g, h);
  }
  var bits = cipher.length * 8, lenBlock = new Array(16).fill(0);
  for (b = 0; b < 4; b++) lenBlock[15 - b] = Math.floor(bits / Math.pow(256, b)) & 0xff;
  for (b = 0; b < 16; b++) g[b] ^= lenBlock[b];
  g = gcmMul_(g, h);
  var s = aesEncryptBlock_(rk, j0);
  var tag = g.map(function (v, i) { return v ^ s[i]; });
  return { data: out, tag: tag };
}

/** Krypterar: returnerar chiffertext + 16 byte tagg. key 16 byte, nonce 12 byte. */
function aesGcmEncrypt_(key, nonce, plain) {
  var r = gcmCore_(key, nonce, plain, true);
  return r.data.concat(r.tag);
}

/** Dekrypterar chiffertext + tagg. Kastar om taggen inte stämmer. */
function aesGcmDecrypt_(key, nonce, cipherAndTag) {
  var cipher = cipherAndTag.slice(0, cipherAndTag.length - 16);
  var tag = cipherAndTag.slice(cipherAndTag.length - 16);
  var r = gcmCore_(key, nonce, cipher, false);
  var diff = 0;
  for (var i = 0; i < 16; i++) diff |= r.tag[i] ^ tag[i];
  if (diff) throw new Error('AES-GCM: fel tagg');
  return r.data;
}
