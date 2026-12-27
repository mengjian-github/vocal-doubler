// The site's own visual recipe, written by the design stage and owned by the
// site's engineer from then on. PageRenderer links it in every page's <head>.
// The page's geometry is the platform's layout kit (app/frame.css); the site's
// look is this recipe and the styles its engineer writes. Rules that fetch,
// execute or cover the page are not allowed in it.
export const recipeStyles: string = ":root{--background:#0E1A1B;--surface:#FFFFFF;--surface-alt:#F1F4F2;--text:color-mix(in srgb,var(--text-on-dark) 92%,var(--background));--text-on-dark:#F2F5F4;--text-on-light:#12211F;--accent:#F2A03D;--on-accent:#1A1206;--accent-ink:var(--text);--secondary:#17302E;--line:#2A4441;--radius:14px;--radius-control:9px;--font-heading:'Instrument Sans',system-ui,sans-serif;--font-body:'Inter',system-ui,sans-serif;}html,body{background:var(--background);color:var(--text-on-dark);font-family:var(--font-body);line-height:1.6;}h1,h2,h3{font-family:var(--font-heading);font-weight:600;letter-spacing:-0.01em;}a{color:var(--accent);}button{font:inherit;border-radius:var(--radius-control);}@media (prefers-reduced-motion: reduce){*{animation:none!important;transition:none!important;}}";
