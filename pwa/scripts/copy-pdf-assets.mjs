// Copies PDF.js worker runtime from node_modules into public/pdf/ so PDF
// parsing runs 100% locally with zero external CDN or network requests.
//
// public/pdf/ is .gitignored — this script runs in predev / prebuild / prepreview.

import { copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pwaRoot = join(here, "..");
const nodeModules = join(pwaRoot, "node_modules");
const pdfOut = join(pwaRoot, "public", "pdf");

if (existsSync(pdfOut)) {
  rmSync(pdfOut, { recursive: true, force: true });
}
mkdirSync(pdfOut, { recursive: true });

const srcWorker = join(nodeModules, "pdfjs-dist", "build", "pdf.worker.min.mjs");
const destWorker = join(pdfOut, "pdf.worker.min.mjs");
copyFileSync(srcWorker, destWorker);

const sizeMb = (statSync(destWorker).size / (1024 * 1024)).toFixed(2);
console.log(`Copied pdf.worker.min.mjs (${sizeMb} MB) into public/pdf/`);
