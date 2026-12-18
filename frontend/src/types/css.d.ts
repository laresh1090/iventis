import "react";

// Allow CSS custom properties (--notch, --accent, --r…) in style objects.
declare module "react" {
  interface CSSProperties {
    [key: `--${string}`]: string | number | undefined;
  }
}
