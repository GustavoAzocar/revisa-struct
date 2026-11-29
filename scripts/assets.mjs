import { mkdir, cp } from "node:fs/promises";
const pdfjs = "node_modules/pdfjs-dist/";
const dest = "public/vendor/pdfjs/";
await mkdir(dest, { recursive: true });
for (const path of ["LICENSE", "cmaps", "wasm", "standard_fonts"])
  await cp(pdfjs + path, dest + path, { recursive: true });
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"])
  await cp(pdfjs + "legacy/build/" + name, dest + name);
await mkdir("public/vendor/pdf-lib", { recursive: true });
await cp(
  "node_modules/pdf-lib/dist/pdf-lib.min.js",
  "public/vendor/pdf-lib/pdf-lib.min.js",
);
await cp("node_modules/pdf-lib/LICENSE.md", "public/vendor/pdf-lib/LICENSE.md");
