import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const write = args[0] === "--write";
if (write) args.shift();
if (args.length !== 0 && args.length !== 2) {
    throw new Error("Usage: node sync.mjs [--write] [ios-repo android-repo]");
}
const roots = args.length ? args : ["../../../../../cent-x", "../../../../../centx"].map(
    path => resolve(import.meta.dirname, path),
);
const targets = [
    resolve(roots[0], "CentX/Tests/WidgetParityFixtures"),
    resolve(roots[1], "androidApp/src/androidTest/assets/widget-parity"),
];
const cases = JSON.parse(await readFile(new URL("cases.json", import.meta.url), "utf8"));
const fixtureNames = [...new Set(["animated-image.js", "cases.json", ...cases.map(({ source }) => source)])].sort();
const fixtures = await Promise.all(fixtureNames.map(async name => [
    name, await readFile(new URL(name, import.meta.url)),
]));
const hashes = Object.fromEntries(fixtures.map(([name, bytes]) => [
    name, createHash("sha256").update(bytes).digest("hex"),
]));
fixtures.push(["sha256.json", Buffer.from(JSON.stringify(hashes, null, 2) + "\n")]);

for (const target of targets) {
    if (write) await mkdir(target, { recursive: true });
    for (const [name, bytes] of fixtures) {
        const path = resolve(target, name);
        if (write) await writeFile(path, bytes);
        else assert.ok(bytes.equals(await readFile(path)), "Stale fixture " + path);
    }
    assert.deepEqual((await readdir(target)).sort(), fixtures.map(([name]) => name).sort(), "Unexpected fixture at " + target);
    console.log(target);
}
console.log("#372 SHA-256 " + hashes["accounts-overview-372.js"]);
