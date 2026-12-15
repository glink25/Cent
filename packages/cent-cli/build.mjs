import { chmod, copyFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL(".", import.meta.url));
const outfile = resolve(root, "dist/cent-cli.mjs");
const { version } = JSON.parse(
    await readFile(resolve(root, "package.json"), "utf8"),
);

await build({
    absWorkingDir: root,
    entryPoints: ["src/index.ts"],
    outfile,
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    define: { CENT_CLI_VERSION: JSON.stringify(version) },
    alias: {
        "@": resolve(root, "../../apps/cent/src"),
    },
    banner: { js: "#!/usr/bin/env node" },
});
await chmod(outfile, 0o755);
await copyFile(resolve(root, "../../LICENSE"), resolve(root, "dist/LICENSE"));
