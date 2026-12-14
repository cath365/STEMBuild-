/** The scripts, styles and fonts a page names, so that a saved copy opens looking right. */
export const assetsIn = (html: string) => [...new Set([...html.matchAll(/\/_next\/static\/[A-Za-z0-9_\-./~%()[\]]+\.(?:css|js|woff2)/g)].map((m) => m[0]))];
