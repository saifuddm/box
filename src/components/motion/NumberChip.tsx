import type { ReactNode } from "react";
import NumberFlow, { type NumberFlowProps } from "@number-flow/react";
import { cn } from "@/lib/utils";

/** Timing for digits that change every second, so each roll ends well before the next tick. */
const FAST_ROLL = {
  transformTiming: { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" },
  spinTiming: { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" },
};

/** A rounded pill for box stats. `warn` is amber and `crit` red. */
export function Chip({
  tone,
  icon,
  children,
  className,
}: {
  tone?: "warn" | "crit";
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("chip", tone, className)}>
      {icon}
      {children}
    </span>
  );
}

/** A number that rolls to its new value. `fast` suits digits that change every second. */
export function Rolling({
  fast,
  ...props
}: NumberFlowProps & { fast?: boolean }) {
  return <NumberFlow {...(fast ? FAST_ROLL : {})} {...props} />;
}

/** A chip whose number rolls to its new value, such as "3 of 25 items". */
export function NumberChip({
  tone,
  icon,
  ...props
}: NumberFlowProps & { tone?: "warn" | "crit"; icon?: ReactNode }) {
  return (
    <Chip tone={tone} icon={icon}>
      <NumberFlow {...props} />
    </Chip>
  );
}
