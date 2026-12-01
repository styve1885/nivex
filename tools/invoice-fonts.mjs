/**
 * Refait `src/lib/invoice-fonts.ts`, les polices du PDF des factures :
 * Cormorant Garamond SemiBold (NIVEX, FACTURE, le total) et Jost Regular et
 * Medium (le texte), en TTF statiques réduits aux signes latins (ASCII,
 * Latin-1, Latin étendu A, guillemets, tirets, espaces fines), tirés de
 * Google Fonts. Les deux familles sont sous licence SIL Open Font License
 * 1.1, qui permet de les inclure. Lancer depuis la racine :
 *
 *   node tools/invoice-fonts.mjs
 */
import { writeFileSync } from "node:fs";

const chars = [
  ...Array.from({ length: 0x7f - 0x20 }, (_, i) => 0x20 + i),
  ...Array.from({ length: 0x180 - 0xa0 }, (_, i) => 0xa0 + i),
  0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x202f, 0x2212, 0x2009, 0x20ac, 0x2116,
].map((c) => String.fromCodePoint(c)).join("");

const FONTS = [
  ["JOST_REGULAR", "Jost", 400],
  ["JOST_MEDIUM", "Jost", 500],
  ["CORMORANT_SEMIBOLD", "Cormorant Garamond", 600],
];

let out = `/* Fichier produit par tools/invoice-fonts.mjs : ne pas modifier à la main.
   Polices sous licence SIL Open Font License 1.1 (Jost : Owen Earl ;
   Cormorant Garamond : Christian Thalmann), réduites aux signes latins. */\n\n`;
for (const [name, family, weight] of FONTS) {
  const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&text=${encodeURIComponent(chars)}`;
  const css = await (await fetch(url)).text();
  const src = /url\((https:\/\/[^)]+)\)/.exec(css)?.[1];
  if (!src) throw new Error(`pas de fichier pour ${family} ${weight}`);
  const data = Buffer.from(await (await fetch(src)).arrayBuffer());
  if (data.subarray(0, 4).toString("hex") !== "00010000") throw new Error(`${family} ${weight} n'est pas un TTF`);
  out += `export const ${name} = "${data.toString("base64")}";\n`;
  console.log(name, data.length);
}
writeFileSync("src/lib/invoice-fonts.ts", out);
