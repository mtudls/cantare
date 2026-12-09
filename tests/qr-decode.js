// A small independent QR reader for tests (versions 1-6, byte mode, no error correction: the input is a clean SVG).
// It shares no code with public/js/qr.js, so "the QR decodes to the right URL" is a real check of the generator.
const BLOCKS = {
  // version: { level: [blocks, dataCodewordsPerBlock, (second group) blocks, dataCodewords] }
  1: { L: [1, 19], M: [1, 16], Q: [1, 13], H: [1, 9] },
  2: { L: [1, 34], M: [1, 28], Q: [1, 22], H: [1, 16] },
  3: { L: [1, 55], M: [1, 44], Q: [2, 17], H: [2, 13] },
  4: { L: [1, 80], M: [2, 32], Q: [2, 24], H: [4, 9] },
  5: { L: [1, 108], M: [2, 43], Q: [2, 15, 2, 16], H: [2, 11, 2, 12] },
  6: { L: [2, 68], M: [4, 27], Q: [4, 19], H: [4, 15] },
};
const MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];
const LEVELS = { 1: 'L', 0: 'M', 3: 'Q', 2: 'H' };

/** Module matrix from an SVG made of 1×1 "M<x>,<y>h1v1h-1z" squares inside a viewBox with a quiet zone. */
export function matrixFromSvg(svg) {
  const total = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)[1]);
  const cells = [...svg.matchAll(/M(\d+),(\d+)h1v1h-1z/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const quiet = Math.min(...cells.map(([x]) => x));
  const size = total - 2 * quiet;
  const mat = Array.from({ length: size }, () => new Array(size).fill(0));
  for (const [x, y] of cells) mat[y - quiet][x - quiet] = 1;
  return mat;
}

function isFunction(size, version, r, c) {
  if (r <= 8 && c <= 8) return true; // top-left finder + format
  if (r <= 8 && c >= size - 8) return true; // top-right
  if (r >= size - 8 && c <= 8) return true; // bottom-left (+ dark module)
  if (r === 6 || c === 6) return true; // timing
  if (version >= 2) {
    const a = size - 7;
    if (Math.abs(r - a) <= 2 && Math.abs(c - a) <= 2) return true; // the one alignment pattern of versions 2-6
  }
  return false;
}

export function decodeQrMatrix(mat) {
  const size = mat.length;
  const version = (size - 17) / 4;
  if (!BLOCKS[version]) throw new Error(`unsupported QR version ${version}`);
  // format info: 15 bits around the top-left finder, most significant first, XOR 101010000010010
  const pos = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  let fmt = 0;
  for (const [r, c] of pos) fmt = (fmt << 1) | mat[r][c];
  fmt ^= 0b101010000010010;
  const level = LEVELS[fmt >> 13];
  const mask = MASKS[(fmt >> 10) & 7];
  // zigzag read
  const bits = [];
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let k = 0; k < size; k += 1) {
      const r = up ? size - 1 - k : k;
      for (const c of [col, col - 1]) {
        if (isFunction(size, version, r, c)) continue;
        bits.push(mat[r][c] ^ (mask(r, c) ? 1 : 0));
      }
    }
    up = !up;
  }
  const codewords = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) codewords.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  // de-interleave the data codewords
  const [n1, d1, n2 = 0, d2 = 0] = BLOCKS[version][level];
  const blocks = [...Array(n1).fill(d1), ...Array(n2).fill(d2)].map((len) => ({ len, data: [] }));
  let at = 0;
  for (let i = 0; i < Math.max(d1, d2); i += 1) for (const b of blocks) if (i < b.len) b.data.push(codewords[at++]);
  const data = blocks.flatMap((b) => b.data);
  const stream = data.map((b) => b.toString(2).padStart(8, '0')).join('');
  if (stream.slice(0, 4) !== '0100') throw new Error(`not byte mode: ${stream.slice(0, 4)}`);
  const count = parseInt(stream.slice(4, 12), 2);
  const bytes = [];
  for (let i = 0; i < count; i += 1) bytes.push(parseInt(stream.slice(12 + i * 8, 20 + i * 8), 2));
  return Buffer.from(bytes).toString('utf8');
}

export const decodeQrSvg = (svg) => decodeQrMatrix(matrixFromSvg(svg));
