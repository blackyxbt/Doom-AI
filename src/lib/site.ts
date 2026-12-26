export const SITE_NAME = "Doom AI";

/** Public site origin, used for share links and WalletConnect metadata. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.heydoomai.xyz").replace(/\/$/, "");

/** Host shown on generated share images, e.g. "www.heydoomai.xyz". */
export const SITE_HOST = SITE_URL.replace(/^https?:\/\//, "");

/** Optional link to the source code, shown in the toolbar and footer when set. */
export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL || "";

export const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/agent", label: "Agent" },
  { href: "/docs", label: "Docs" },
] as const;
