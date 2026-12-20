import type React from "react";
import { useTheme } from "@/components/ThemeProvider";
import { Toaster as Sonner, type ToasterProps } from "sonner";

const safeOffset = (px: number) => ({
  top: `calc(${px}px + env(safe-area-inset-top))`,
  right: `calc(${px}px + env(safe-area-inset-right))`,
  bottom: `calc(${px}px + env(safe-area-inset-bottom))`,
  left: `calc(${px}px + env(safe-area-inset-left))`,
});

const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme();

  return (
    <Sonner
      theme={resolvedTheme}
      className="toaster group"
      // Keep toasts clear of the home indicator and rounded corners when Box runs as an installed app.
      offset={safeOffset(24)}
      mobileOffset={safeOffset(16)}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
