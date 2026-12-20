export type Point = { x: number; y: number; w: number };
/**
 * `ink` indexes the palette's inks, or is null for the eraser, so a theme change recolors the whole sketch. `touch`
 * marks strokes a finger drew, which a pen landing can throw away.
 */
export type Stroke = { ink: number | null; points: Point[]; touch: boolean };

/**
 * A sketch's strokes ride inside its PNG in a private chunk, so the picture stays an ordinary image everywhere
 * and the editor can open the strokes again. The name follows the PNG rules: lowercase first letter for
 * ancillary (viewers skip it), lowercase second for private, uppercase third, lowercase fourth for safe to copy.
 */
const CHUNK = "bjSk";
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

type Stored = { v: 1; strokes: { ink: number | null; points: number[] }[] };

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function through(bytes: Uint8Array, stream: TransformStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Each chunk's type and where its data starts and ends, or null when the bytes aren't a PNG. */
function chunks(png: Uint8Array) {
  if (SIGNATURE.some((b, i) => png[i] !== b)) return null;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const found: { type: string; start: number; end: number }[] = [];
  for (let at = 8; at + 12 <= png.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const start = at + 8;
    if (start + length + 4 > png.length) return null;
    found.push({ type, start, end: start + length });
    at = start + length + 4;
  }
  return found;
}

/** Adds the strokes to the PNG, just before its end. */
export async function writeSketch(png: Blob, strokes: Stroke[]): Promise<Blob> {
  const stored: Stored = {
    v: 1,
    strokes: strokes.map((s) => ({
      ink: s.ink,
      points: s.points.flatMap((p) => [
        Math.round(p.x * 10) / 10,
        Math.round(p.y * 10) / 10,
        Math.round(p.w * 100) / 100,
      ]),
    })),
  };
  const data = await through(
    new TextEncoder().encode(JSON.stringify(stored)),
    new CompressionStream("deflate"),
  );
  const bytes = new Uint8Array(await png.arrayBuffer());
  const end = chunks(bytes)?.find((c) => c.type === "IEND");
  if (!end) throw new Error("Not a PNG");
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(CHUNK), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  const iend = end.start - 8;
  return new Blob(
    [bytes.subarray(0, iend), chunk, bytes.subarray(iend)] as BlobPart[],
    { type: "image/png" },
  );
}

/** The strokes saved in a sketch's PNG, or null when it has none, such as any other image. */
export async function readSketch(png: ArrayBuffer): Promise<Stroke[] | null> {
  const bytes = new Uint8Array(png);
  const chunk = chunks(bytes)?.find((c) => c.type === CHUNK);
  if (!chunk) return null;
  try {
    const json = await through(
      bytes.subarray(chunk.start, chunk.end),
      new DecompressionStream("deflate"),
    );
    const stored = JSON.parse(new TextDecoder().decode(json)) as Stored;
    if (stored?.v !== 1 || !Array.isArray(stored.strokes)) return null;
    const strokes: Stroke[] = [];
    for (const s of stored.strokes) {
      const { ink, points } = s;
      if (ink !== null && !Number.isInteger(ink)) return null;
      if (!Array.isArray(points) || !points.length || points.length % 3)
        return null;
      if (!points.every(Number.isFinite)) return null;
      const out: Point[] = [];
      for (let i = 0; i < points.length; i += 3)
        out.push({ x: points[i], y: points[i + 1], w: points[i + 2] });
      strokes.push({ ink, points: out, touch: false });
    }
    return strokes;
  } catch {
    return null;
  }
}
