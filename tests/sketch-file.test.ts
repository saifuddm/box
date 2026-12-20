import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readSketch, writeSketch, type Stroke } from "@/lib/sketch-file";

// A 1×1 PNG, as a canvas would make it.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

/** Each chunk's type, after checking its CRC, which a viewer may refuse the image over. */
function chunkTypes(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer);
  const types: string[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    expect(view.getUint32(at + 8 + length)).toBe(
      crc32(bytes.subarray(at + 4, at + 8 + length)),
    );
    types.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)));
    at += 12 + length;
  }
  return types;
}

describe("sketch PNG", () => {
  const strokes: Stroke[] = [
    {
      ink: 2,
      touch: true,
      points: [
        { x: 10.04, y: 20.06, w: 3.333 },
        { x: 11, y: 22, w: 4 },
      ],
    },
    { ink: null, touch: false, points: [{ x: 5, y: 6, w: 24 }] },
  ];

  it("keeps the strokes inside the picture and reads them back", async () => {
    const blob = await writeSketch(new Blob([PNG]), strokes);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // Still a PNG that ends with IEND, with the strokes just before it.
    expect(chunkTypes(bytes)).toEqual(["IHDR", "IDAT", "bjSk", "IEND"]);
    expect(await readSketch(bytes.buffer)).toEqual([
      {
        ink: 2,
        touch: false,
        points: [
          { x: 10, y: 20.1, w: 3.33 },
          { x: 11, y: 22, w: 4 },
        ],
      },
      { ink: null, touch: false, points: [{ x: 5, y: 6, w: 24 }] },
    ]);
  });

  it("finds no strokes in other pictures", async () => {
    expect(await readSketch(PNG.slice().buffer)).toBeNull();
    expect(
      await readSketch(new TextEncoder().encode("nope").buffer),
    ).toBeNull();
  });
});
