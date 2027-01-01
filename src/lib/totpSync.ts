/**
 * Synchronous RFC 3174 SHA-1, RFC 2104 HMAC-SHA1, and RFC 4226 HOTP helpers
 * used by `validateTOTP` so callers can synchronously validate 6-digit RFC 6238
 * TOTP tokens against a Base32 secret and time-step drift window (#996).
 */

function sha1(message: Uint8Array): Uint8Array {
  const bitLen = message.length * 8;
  const padLen = (((56 - ((message.length + 1) % 64)) + 64) % 64);
  const totalLen = message.length + 1 + padLen + 8;
  const padded = new Uint8Array(totalLen);
  padded.set(message);
  padded[message.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Int32Array(80);

  for (let chunk = 0; chunk < totalLen; chunk += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = view.getInt32(chunk + t * 4, false);
    }
    for (let t = 16; t < 80; t++) {
      const x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
      w[t] = (x << 1) | (x >>> 31);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let t = 0; t < 80; t++) {
      let f: number;
      let k: number;
      if (t < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (t < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (t < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[t]) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setInt32(0, h0, false);
  outView.setInt32(4, h1, false);
  outView.setInt32(8, h2, false);
  outView.setInt32(12, h3, false);
  outView.setInt32(16, h4, false);
  return out;
}

function hmacSha1(key: Uint8Array, data: Uint8Array): Uint8Array {
  const blockSize = 64;
  const effectiveKey = key.length > blockSize ? sha1(key) : key;
  const ipad = new Uint8Array(blockSize + data.length);
  const opad = new Uint8Array(blockSize + 20);

  for (let i = 0; i < blockSize; i++) {
    const kb = i < effectiveKey.length ? effectiveKey[i] : 0;
    ipad[i] = kb ^ 0x36;
    opad[i] = kb ^ 0x5c;
  }
  ipad.set(data, blockSize);
  const inner = sha1(ipad);
  opad.set(inner, blockSize);
  return sha1(opad);
}

export function generateHOTPSync(
  keyBytes: Uint8Array,
  counter: number,
  digits: number = 6,
): string {
  const counterBytes = new Uint8Array(8);
  let counterValue = counter;
  for (let i = 7; i >= 0; i--) {
    counterBytes[i] = counterValue & 0xff;
    counterValue = Math.floor(counterValue / 256);
  }

  const hmac = hmacSha1(keyBytes, counterBytes);
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % Math.pow(10, digits);
  return otp.toString().padStart(digits, "0");
}
