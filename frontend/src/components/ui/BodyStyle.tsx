/** Applies the per-page <body> styling of the HTML build (see globals.css). */
export function BodyStyle({ tokens }: { tokens: string }) {
  return <div hidden data-body={tokens} />;
}
