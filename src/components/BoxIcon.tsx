import boxSvg from "../../public/box.svg?raw";

/** The Box icon's single path, read from public/box.svg so the icon never drifts from the favicon. */
const BOX_PATH = boxSvg.match(/ d="([^"]+)"/)![1];

/** Box's icon as an inline SVG that takes the surrounding text color. */
export function BoxIcon({
  size = 24,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 1024 1024"
      width={size}
      height={size}
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d={BOX_PATH} fillRule="evenodd" />
    </svg>
  );
}
