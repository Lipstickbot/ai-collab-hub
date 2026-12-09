// The logo: two chats whose overlap (the shared project) glows. Source files are in assets/.

const A = "M26 12 H46 A18 18 0 0 1 64 30 V42 A18 18 0 0 1 46 60 H24 L8 70 V30 A18 18 0 0 1 26 12Z";
const B = "M54 40 H74 A18 18 0 0 1 92 58 V88 L76 78 H54 A18 18 0 0 1 36 60 V58 A18 18 0 0 1 54 40Z";
const GRADIENT =
  '<stop offset="0" stop-color="#FF8A3D"/><stop offset=".5" stop-color="#FF3D7F"/><stop offset="1" stop-color="#8B5CFF"/>';

/** The mark for HTML pages: the chats take the text color, so it fits light and dark pages. */
export function markSvg(size = 28): string {
  return (
    `<svg viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">` +
    `<defs><linearGradient id="brand-g" x1="0" y1="0" x2="1" y2="1">${GRADIENT}</linearGradient>` +
    `<clipPath id="brand-c"><path d="${A}"/></clipPath></defs>` +
    `<path d="${A}" fill="currentColor"/><path d="${B}" fill="currentColor"/>` +
    `<path d="${B}" fill="url(#brand-g)" clip-path="url(#brand-c)"/></svg>`
  );
}

/** The app icon (gradient tile), as an SVG favicon data URL. */
export const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><defs><linearGradient id="ig" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8A3D"/><stop offset=".5" stop-color="#FF3D7F"/><stop offset="1" stop-color="#8B5CFF"/></linearGradient></defs><rect width="100" height="100" rx="23" fill="url(#ig)"/><g transform="translate(13 14) scale(.74)"><defs><clipPath id="ic"><path d="M26 12 H46 A18 18 0 0 1 64 30 V42 A18 18 0 0 1 46 60 H24 L8 70 V30 A18 18 0 0 1 26 12Z"/></clipPath></defs><path d="M26 12 H46 A18 18 0 0 1 64 30 V42 A18 18 0 0 1 46 60 H24 L8 70 V30 A18 18 0 0 1 26 12Z" fill="#fff"/><path d="M54 40 H74 A18 18 0 0 1 92 58 V88 L76 78 H54 A18 18 0 0 1 36 60 V58 A18 18 0 0 1 54 40Z" fill="#fff"/><path d="M54 40 H74 A18 18 0 0 1 92 58 V88 L76 78 H54 A18 18 0 0 1 36 60 V58 A18 18 0 0 1 54 40Z" fill="#111118" clip-path="url(#ic)"/></g></svg>')}`;
