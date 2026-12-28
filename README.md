# Last-Line Deduper

Keeps each distinct line of the input once — the copy at its last
occurrence — in the order of those last occurrences, byte-exactly.

`main.ts` (Node.js 22, built-in modules only) reads the single file in
`/input` and writes the answer to the matching file in `/output`.

## How it works

The file is walked backwards, line by line, over its raw bytes:

- A custom open-addressing hash table (one `Int32Array`) holds the lines
  already met on the backward walk — exactly the lines whose last
  occurrence has been passed. A line met for the first time is therefore
  a last occurrence and is kept; later meetings (earlier copies) drop.
- Kept lines are copied backwards into the tail of the same buffer, so
  they pack together in output order with no second buffer and no
  per-line allocation. The table stores each kept line's new position;
  its trailing LF marks its length.
- Short lines are hashed from two overlapping 4-byte words, longer lines
  word by word over the whole line. Every hash hit is verified byte for
  byte, so collisions (including the planted 32-bit hash collisions)
  cost time only, never correctness. Lines are never decoded, so UTF-8
  composition, trailing blanks/tabs, capitals and leading zeros all stay
  distinct, and only LF ends a line.
- A sentinel LF temporarily replaces the first byte so the backward
  line-start scan needs no bounds check; the first line's byte is
  restored before it is hashed.
- The table is sized from the file size and grows by rehashing if
  probing ever gets long.

Variants measured locally on the practice file (739,500 lines) and
synthetic files (all-unique short lines, identifiers, long lines, tiny
lines): this backward byte walk with a packed-word hash and in-place
packing beat a fused scan-and-hash walk, `lastIndexOf`-based scanning,
`DataView`/`readUInt32LE` packing, `Buffer.copy` packing, sampled
hashing of long lines, and a split-into-strings `Set` baseline by a wide
margin (roughly 2x the Set baseline on the practice file in-process).
