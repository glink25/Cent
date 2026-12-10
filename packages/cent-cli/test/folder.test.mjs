import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
async function loadSyncer(t) {
    const dir = await mkdtemp(join(tmpdir(), "cent-folder-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const result = await build({
        absWorkingDir: root,
        stdin: {
            contents: 'export { createWebDAVSyncer } from "@/tidal/web-dav";',
            resolveDir: root,
        },
        bundle: true,
        write: false,
        format: "esm",
        platform: "node",
        alias: { "@": resolve(root, "../../apps/cent/src") },
        plugins: [
            {
                name: "unused-proxy",
                setup(builder) {
                    builder.onResolve(
                        { filter: /^@\/utils\/fetch-proxy$/ },
                        () => ({ path: "proxy", namespace: "stub" }),
                    );
                    builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
                        contents:
                            "export const registerProxy = () => () => {};",
                    }));
                },
            },
        ],
    });
    const path = join(dir, "syncer.mjs");
    await writeFile(path, result.outputFiles[0].text);
    return (await import(pathToFileURL(path).href)).createWebDAVSyncer;
}
function memoryClient() {
    const files = new Map([
        ["cent-journal-a/meta.json", "{}"],
        ["dairy/meta.json", "{}"],
        ["other/readme.txt", "other"],
        ["broken/meta.json", "{"],
        ["array/meta.json", "[]"],
        ["null/meta.json", "null"],
    ]);
    const dirs = new Set([
        "cent-journal-a",
        "dairy",
        "other",
        "broken",
        "array",
        "null",
    ]);
    const normalize = (p) => p.replace(/^\/+|\/+$/g, "");
    const client = {
        async getDirectoryContents(path, options = {}) {
            const base = normalize(path);
            const prefix = base ? `${base}/` : "";
            const stat = (name, type) => ({
                filename: name,
                basename: name.split("/").at(-1),
                type,
                size: 0,
                lastmod: "",
                etag: "",
            });
            return [...dirs]
                .filter(
                    (n) =>
                        n.startsWith(prefix) &&
                        !n.slice(prefix.length).includes("/") &&
                        n !== base,
                )
                .map((n) => stat(n, "directory"))
                .concat(
                    [...files.keys()]
                        .filter(
                            (n) =>
                                n.startsWith(prefix) &&
                                (options.deep ||
                                    !n.slice(prefix.length).includes("/")),
                        )
                        .map((n) => stat(n, "file")),
                );
        },
        async getFileContents(path, options) {
            const value = files.get(normalize(path));
            if (value === undefined)
                throw Object.assign(new Error("Missing"), { status: 404 });
            return options?.format === "text"
                ? value
                : new TextEncoder().encode(value).buffer;
        },
        async createDirectory(path) {
            dirs.add(normalize(path));
        },
        async putFileContents(path, value) {
            files.set(normalize(path), value);
        },
        async deleteFile(path) {
            files.delete(normalize(path));
        },
    };
    return { files, dirs, client };
}
test("folder discovery uses metadata and reads/writes ledger, Zen and assets directly", async (t) => {
    const create = await loadSyncer(t);
    const { files, dirs, client } = memoryClient();
    const config = { remoteUrl: "", baseDir: "", discoverByMetadata: true };
    const ledger = create(config, client);
    assert.deepEqual(await ledger.fetchAllStore(), ["cent-journal-a", "dairy"]);
    await ledger.uploadContent("dairy", [
        { path: "ledger-0.json", content: [] },
    ]);
    const structure = await ledger.fetchStructure("dairy");
    assert.equal(structure.meta.path, "meta.json");
    assert.equal(structure.chunks[0].path, "ledger-0.json");
    const zen = create({ ...config, entryName: "zen" }, client);
    await zen.uploadContent("dairy", [{ path: "zen-0.json", content: [] }]);
    assert.equal(
        (await zen.fetchStructure("dairy")).chunks[0].path,
        "zen-0.json",
    );
    const key = ledger.transformAsset(
        new File(["image"], "ticket.png"),
        "dairy",
    );
    assert.match(key, /^dairy\/assets\//);
    await client.putFileContents(key, "image");
    assert.equal(await (await ledger.getAsset(key, "dairy")).text(), "image");
    assert.equal(
        await (await ledger.getAsset(`cent/${key}`, "dairy")).text(),
        "image",
    );
    await ledger.createStore("new");
    assert.ok(files.has("cent-journal-new/meta.json"));
    assert.ok(!dirs.has("cent"));
    assert.ok(![...files.keys()].some((p) => p.includes("storage-id")));
    assert.deepEqual(await create(config, client).fetchAllStore(), [
        "cent-journal-a",
        "dairy",
        "cent-journal-new",
    ]);
});
test("default WebDAV still discovers prefixed children under cent", async (t) => {
    const create = await loadSyncer(t);
    const { client, dirs } = memoryClient();
    dirs.add("cent");
    dirs.add("cent/cent-journal-legacy");
    dirs.add("cent/dairy");
    assert.deepEqual(await create({ remoteUrl: "" }, client).fetchAllStore(), [
        "cent-journal-legacy",
    ]);
});
