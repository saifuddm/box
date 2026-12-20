import boxSvg from "../../public/box.svg?raw";

/** The Boxjelly mark's paths, read from public/box.svg so the icon never drifts from the favicon. */
const PARTS = [...boxSvg.matchAll(/<path id="([^"]+)" fill="([^"]+)" d="([^"]+)"/g)].map(
  ([, id, fill, d]) => ({ id, fill, d }),
);

/** The Boxjelly mark, in its own colors, as an inline SVG. */
export function BoxIcon({
  size = 24,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      // Cropped to the mark, which spans y 134 to 912 of box.svg's 1024px square, so it fills its tile.
      viewBox="112 123 800 800"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
    >
      {PARTS.map(({ id, fill, d }) => (
        <path key={id} fill={fill} d={d} />
      ))}
    </svg>
  );
}
