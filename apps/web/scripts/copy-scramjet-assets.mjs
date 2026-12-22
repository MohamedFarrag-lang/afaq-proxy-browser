import { copyFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(scriptDir, "..");
const targetDir = join(appRoot, "public", "scramjet");

function resolvePackageRoot(pkgName) {
  const directPath = join(appRoot, "node_modules", pkgName);
  if (existsSync(directPath)) {
    return realpathSync(directPath);
  }
  const rootPath = join(appRoot, "..", "..", "node_modules", pkgName);
  if (existsSync(rootPath)) {
    return realpathSync(rootPath);
  }
  throw new Error(`Could not locate installed package: ${pkgName}`);
}

const scramjetRoot = resolvePackageRoot("@mercuryworkshop/scramjet");
const controllerRoot = resolvePackageRoot("@mercuryworkshop/scramjet-controller");
const proxyTransportsRoot = resolvePackageRoot("@mercuryworkshop/proxy-transports");
const libcurlRoot = resolvePackageRoot("@mercuryworkshop/libcurl-transport");
const epoxyRoot = resolvePackageRoot("@mercuryworkshop/epoxy-transport");

const filesToCopy = [
  [join(scramjetRoot, "dist", "scramjet.js"), join(targetDir, "scramjet.js")],
  [join(scramjetRoot, "dist", "scramjet.wasm"), join(targetDir, "scramjet.wasm")],
  [
    join(controllerRoot, "dist", "controller.api.js"),
    join(targetDir, "controller.api.js"),
  ],
  [
    join(controllerRoot, "dist", "controller.inject.js"),
    join(targetDir, "controller.inject.js"),
  ],
  [
    join(controllerRoot, "dist", "controller.sw.js"),
    join(targetDir, "controller.sw.js"),
  ],
  [
    join(proxyTransportsRoot, "dist", "index.mjs"),
    join(targetDir, "proxy-transports.mjs"),
  ],
  [
    join(libcurlRoot, "dist", "index.mjs"),
    join(targetDir, "libcurl-transport.mjs"),
  ],
  [
    join(epoxyRoot, "dist", "index.mjs"),
    join(targetDir, "epoxy-transport.mjs"),
  ],
];

mkdirSync(targetDir, { recursive: true });

for (const [src, dest] of filesToCopy) {
  if (!existsSync(src)) {
    throw new Error(`Missing required Scramjet/transport asset: ${src}`);
  }
  copyFileSync(src, dest);
}

console.log(
  `Synced ${filesToCopy.length} Scramjet v2 & transport assets to public/scramjet/`,
);
