// Writes src/app/icon.svg from the MARK bitmap in src/components/Logo.tsx (cursor drawn solid).
//   node scripts/build-icon.mjs
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync(new URL("../src/components/Logo.tsx", import.meta.url), "utf8");
const rows = [...src.match(/export const MARK = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
if (rows.length !== 16 || rows.some((r) => r.length !== 16)) throw new Error("MARK must be 16 rows of 16 characters");

const rects = [];
rows.forEach((row, y) => {
  let start = -1;
  for (let x = 0; x <= row.length; x++) {
    const ch = row[x];
    const on = x < row.length && (ch === "#" || ch === "c" || (ch === ":" && (x + y) % 2 === 0));
    if (on && start < 0) start = x;
    if (!on && start >= 0) {
      rects.push(`<rect x="${start}" y="${y}" width="${x - start}" height="1" fill="#000"/>`);
      start = -1;
    }
  }
});

const svg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 17 17" shape-rendering="crispEdges">` +
  `<rect x="2" y="16" width="14" height="1" fill="#000"/><rect x="16" y="2" width="1" height="14" fill="#000"/>` +
  `<rect x="15" y="15" width="1" height="1" fill="#000"/><rect x="1" y="1" width="14" height="14" fill="#fff"/>` +
  rects.join("") +
  `</svg>`;
writeFileSync(new URL("../src/app/icon.svg", import.meta.url), svg);
console.log("wrote src/app/icon.svg");
