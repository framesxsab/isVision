// Copies Tesseract.js v7 worker, WASM core builds, and English traineddata
// from node_modules into public/ocr/ so OCR runs 100% offline with zero
// external CDN or network requests.
//
// public/ocr/ is .gitignored — this script runs in predev / prebuild / prepreview.

import { copyFileSync, mkdirSync, readdirSync, rmSync, existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pwaRoot = join(here, "..");
const nodeModules = join(pwaRoot, "node_modules");
const ocrOut = join(pwaRoot, "public", "ocr");

if (existsSync(ocrOut)) {
  rmSync(ocrOut, { recursive: true, force: true });
}
mkdirSync(ocrOut, { recursive: true });

let copiedCount = 0;
let totalBytes = 0;

function copyAsset(src, destName) {
  const dest = join(ocrOut, destName);
  copyFileSync(src, dest);
  copiedCount += 1;
  totalBytes += statSync(dest).size;
}

// 1. Worker bundle
copyAsset(
  join(nodeModules, "tesseract.js", "dist", "worker.min.js"),
  "worker.min.js"
);

// 2. LSTM WASM core builds (relaxed-SIMD / SIMD / baseline, matching OEM 1)
const coreDir = join(nodeModules, "tesseract.js-core");
for (const file of readdirSync(coreDir)) {
  if (/^tesseract-core.*-lstm\.(?:wasm\.js|wasm)$/.test(file)) {
    copyAsset(join(coreDir, file), file);
  }
}

// 3. English traineddata (LSTM 4.0.0_best_int — 2.95 MB, compatible with OEM 1)
copyAsset(
  join(nodeModules, "@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"),
  "eng.traineddata.gz"
);

const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
console.log(`Copied ${copiedCount} OCR assets (${totalMb} MB) into public/ocr/`);
