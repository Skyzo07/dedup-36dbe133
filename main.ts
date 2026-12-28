// Last-Line Deduper: keep each distinct line once, at its last occurrence,
// in the order of those last occurrences. Byte-exact, LF-terminated.
//
// Method: walk the file backwards line by line. A custom open-addressing
// hash table (single Int32Array) remembers the lines already met, i.e. the
// ones whose last occurrence is in the part already walked. A line met for
// the first time on this backward walk is a last occurrence, so it is copied
// into place from the end of the same buffer: kept lines end up packed
// together, in order, as the tail of the buffer, and that tail is written
// out. No second buffer, no string decoding, no per-line allocation.
//
// Lines are hashed from their bytes (short lines from two overlapping
// 4-byte words, longer lines word by word over the whole line) and a hash
// hit is always verified byte for byte, so hash collisions can only cost
// time, never correctness. The stored copy of a kept line ends with its
// LF, which is how its length is known during verification.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const name = readdirSync('/input')[0];
const buf = readFileSync('/input/' + name);
const n = buf.length;
const u = new Uint8Array(buf.buffer, buf.byteOffset, n);

// Table sized from the file size: about one slot per five bytes, a power
// of two. It grows (rehashing the kept lines) if probing ever gets long,
// which also covers inputs far denser in distinct lines than expected.
let cap = 1024;
while (cap < n / 5) cap <<= 1;
let mask = cap - 1;
let tab = new Int32Array(cap);
let count = 0;
let limit = (cap * 0.8) | 0;

// Used only when rehashing on growth; the main loop inlines the same
// computation, as a call per line measurably costs time.
function hashLine(s: number, end: number, len: number): number {
  if (len <= 8) {
    let w1: number, w2 = 0;
    if (len >= 4) {
      w1 = u[s] | (u[s + 1] << 8) | (u[s + 2] << 16) | (u[s + 3] << 24);
      const t = end - 4;
      w2 = u[t] | (u[t + 1] << 8) | (u[t + 2] << 16) | (u[t + 3] << 24);
    } else {
      w1 = u[s] | (len > 1 ? u[s + 1] << 8 : 0) | (len > 2 ? u[s + 2] << 16 : 0);
    }
    return Math.imul(w1, 0x9e3779b1) ^ Math.imul(w2 ^ len, 0x85ebca6b);
  }
  let h = len | 0;
  for (let j = s; j + 4 <= end; j += 4) {
    h = Math.imul(h ^ (u[j] | (u[j + 1] << 8) | (u[j + 2] << 16) | (u[j + 3] << 24)), 0x9e3779b1);
  }
  const t = end - 4;
  return Math.imul(h ^ (u[t] | (u[t + 1] << 8) | (u[t + 2] << 16) | (u[t + 3] << 24)), 0x85ebca6b);
}

function grow(): void {
  const old = tab;
  cap <<= 1;
  mask = cap - 1;
  limit = (cap * 0.8) | 0;
  tab = new Int32Array(cap);
  for (let i = 0; i < old.length; i++) {
    const st = old[i];
    if (st === 0) continue;
    const o = st - 1;
    let e = o;
    while (u[e] !== 10) e++;
    const h = hashLine(o, e, e - o);
    let slot = (h ^ (h >>> 16)) & mask;
    while (tab[slot] !== 0) slot = (slot + 1) & mask;
    tab[slot] = st;
  }
}

// Sentinel: overwrite the first byte with LF so the backward scan for a
// line start needs no bounds check. The first line is recognised by its
// end position and its first byte is restored before it is hashed.
const firstLF = buf.indexOf(10);
const firstByte = u[0];
u[0] = 10;

let wp = n; // kept lines are packed into buf[wp..n]
let end = n - 1; // index of the LF ending the current line
while (true) {
  let s = end;
  while (u[s - 1] !== 10) s--;
  let len = end - s;
  if (end === firstLF) {
    s = 0;
    len = end;
    u[0] = firstByte;
  }
  let h: number;
  if (len <= 8) {
    let w1: number, w2 = 0;
    if (len >= 4) {
      w1 = u[s] | (u[s + 1] << 8) | (u[s + 2] << 16) | (u[s + 3] << 24);
      const t = end - 4;
      w2 = u[t] | (u[t + 1] << 8) | (u[t + 2] << 16) | (u[t + 3] << 24);
    } else {
      w1 = u[s] | (len > 1 ? u[s + 1] << 8 : 0) | (len > 2 ? u[s + 2] << 16 : 0);
    }
    h = Math.imul(w1, 0x9e3779b1) ^ Math.imul(w2 ^ len, 0x85ebca6b);
  } else {
    h = len | 0;
    for (let j = s; j + 4 <= end; j += 4) {
      h = Math.imul(h ^ (u[j] | (u[j + 1] << 8) | (u[j + 2] << 16) | (u[j + 3] << 24)), 0x9e3779b1);
    }
    const t = end - 4;
    h = Math.imul(h ^ (u[t] | (u[t + 1] << 8) | (u[t + 2] << 16) | (u[t + 3] << 24)), 0x85ebca6b);
  }
  let slot = (h ^ (h >>> 16)) & mask;
  for (;;) {
    const st = tab[slot];
    if (st === 0) {
      if (wp === end + 1) {
        wp = s; // already in place: nothing discarded after it yet
      } else {
        for (let j = end; j >= s; j--) u[--wp] = u[j];
      }
      tab[slot] = wp + 1;
      if (++count > limit) grow();
      break;
    }
    const o = st - 1;
    let eq = u[o + len] === 10;
    if (eq) {
      for (let j = 0; j < len; j++) {
        if (u[o + j] !== u[s + j]) { eq = false; break; }
      }
    }
    if (eq) break; // seen later in the file: this copy is dropped
    slot = (slot + 1) & mask;
  }
  if (end === firstLF) break;
  end = s - 1;
}

writeFileSync('/output/' + name.slice(0, -3) + '.out', buf.subarray(wp));
