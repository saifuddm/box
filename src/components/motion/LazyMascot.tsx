import { lazy, Suspense } from "react";
import { BoxIcon } from "@/components/BoxIcon";
import type { MascotProps } from "./Mascot";

/** The still icon, for when the mascot's code can't load. */
function StillMascot({ size = 96 }: MascotProps) {
  return (
    <div
      className="grid flex-none place-items-center text-mauve"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <BoxIcon size={Math.round(size * 0.8)} />
    </div>
  );
}

// lottie-web is large, so the mascot loads after the page. If it can't, the still icon stands in.
const Mascot = lazy(() =>
  import("./Mascot").catch(() => ({ default: StillMascot })),
);

export function LazyMascot(props: MascotProps) {
  const size = props.size ?? 96;
  return (
    <Suspense
      fallback={
        <div className="flex-none" style={{ width: size, height: size }} />
      }
    >
      <Mascot {...props} />
    </Suspense>
  );
}
