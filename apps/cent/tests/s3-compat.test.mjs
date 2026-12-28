// node --test tests/s3-compat.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("existing S3 settings keep Web ledger, Zen and attachment paths", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "cent-s3-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const output = join(dir, "tidal/s3.cjs");
    execFileSync("node_modules/.bin/esbuild", [
        "src/tidal/s3.ts",
        "src/api/endpoints/s3/index.ts",
        "--bundle",
        "--platform=node",
        "--format=cjs",
        "--out-extension:.js=.cjs",
        "--outdir=" + dir,
    ]);
    const { checkS3Config, createS3Syncer } = createRequire(import.meta.url)(
        output,
    );
    const requests = [];
    const server = createServer((req, res) => {
        const { pathname, searchParams: q } = new URL(
            req.url,
            "http://localhost",
        );
        requests.push([
            req.method,
            decodeURIComponent(pathname),
            q.get("prefix"),
            q.get("max-keys"),
        ]);
        req.resume();
        if (!q.has("list-type"))
            return res.end(req.method === "GET" ? "[]" : "");
        const prefix = q.get("prefix");
        const second = q.has("continuation-token");
        const body = q.has("max-keys")
            ? ""
            : q.has("delimiter")
              ? "<CommonPrefixes><Prefix>" +
                prefix +
                "cent-journal-old/</Prefix></CommonPrefixes>"
              : "<Contents><Key>" +
                prefix +
                (second ? "zen" : "ledger") +
                "-0.json</Key></Contents>" +
                (second
                    ? ""
                    : "<IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken>");
        res.setHeader("Content-Type", "application/xml");
        res.end("<ListBucketResult>" + body + "</ListBucketResult>");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    const original = JSON.stringify({
        endpoint: "http://127.0.0.1:" + server.address().port,
        region: "us-east-1",
        accessKeyId: "fixture",
        secretAccessKey: "fixture",
        bucket: "bucket",
        forcePathStyle: true,
    });
    // Boot the real endpoint using only the existing saved Web credential.
    // No login dialog, storage writes or directory migration are allowed here.
    const previous = Object.getOwnPropertyDescriptor(
        globalThis,
        "localStorage",
    );
    Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: { getItem: (key) => (key === "s3-config" ? original : null) },
    });
    t.after(() => {
        if (previous)
            Object.defineProperty(globalThis, "localStorage", previous);
        else Reflect.deleteProperty(globalThis, "localStorage");
    });
    const { S3Endpoint } = createRequire(import.meta.url)(
        join(dir, "api/endpoints/s3/index.cjs"),
    );
    const restored = S3Endpoint.init({ modal: {} });
    assert.deepEqual(await restored.fetchAllBooks(), [
        { id: "cent-journal-old", name: "old" },
    ]);
    assert.deepEqual(requests, [["GET", "/bucket/", "cent/", null]]);

    for (const settings of [
        {},
        { baseDir: undefined },
        { baseDir: "" },
        { baseDir: "旧目录/team" },
    ]) {
        const config = { ...JSON.parse(original), ...settings };
        const base = settings.baseDir || "cent";
        const store = "cent-journal-old";
        requests.length = 0;
        await checkS3Config(config);
        assert.deepEqual(requests, [["GET", "/bucket/", base + "/", "1"]]);
        for (const entryName of ["ledger", "zen"]) {
            const api = createS3Syncer({ ...config, entryName });
            assert.deepEqual(await api.fetchAllStore(), [store]);
            const { chunks } = await api.fetchStructure(store);
            const path = entryName + "-0.json";
            assert.deepEqual(
                chunks.map((c) => c.path),
                [path],
            );
            await api.fetchContent(store, chunks);
            await api.uploadContent(store, [{ path, content: [] }]);
            for (const method of ["GET", "PUT"]) {
                assert.ok(
                    requests.some(
                        ([m, p]) =>
                            m === method &&
                            p === "/bucket/" + base + "/" + store + "/" + path,
                    ),
                );
            }
            const key = api.transformAsset({ name: "test.png" }, store);
            assert.ok(
                key.startsWith(
                    "s3://bucket/" + base + "/" + store + "/assets/",
                ),
            );
            assert.ok(
                api
                    .assetEntryToPath({ formattedValue: key }, store)
                    .startsWith("assets/"),
            );
        }
    }
});
