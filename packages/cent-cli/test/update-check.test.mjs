import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cent-cli.mjs", import.meta.url));
const { version } = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
);
const nextVersion = `${Number(version.split(".")[0]) + 1}.0.0`;

async function fixture(t) {
    const dir = await mkdtemp(join(tmpdir(), "cent-cli-update-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const preload = join(dir, "mock.mjs");
    const requests = join(dir, "requests");
    const cache = join(dir, "cent-cli", "update.json");
    await writeFile(
        preload,
        [
            'import { appendFileSync } from "node:fs";',
            'for (const stream of [process.stdout, process.stderr]) stream.isTTY = process.env.TEST_TTY === "1";',
            "globalThis.fetch = async (url, { signal }) => {",
            '  appendFileSync(process.env.TEST_REQUESTS, url + "\\n");',
            '  if (process.env.TEST_NPM === "timeout") {',
            "    await new Promise((_, reject) => {",
            '      const timer = setTimeout(() => reject(new Error("missing abort")), 5000);',
            '      signal.addEventListener("abort", () => {',
            "        clearTimeout(timer);",
            "        reject(signal.reason);",
            "      }, { once: true });",
            "    });",
            "  }",
            "  return new Response(process.env.TEST_NPM);",
            "};",
        ].join("\n"),
    );
    const run = (manifest, args = ["--help"], env = {}) => {
        const result = spawnSync(
            process.execPath,
            ["--import", preload, cli, ...args],
            {
                encoding: "utf8",
                timeout: 3500,
                env: {
                    ...process.env,
                    CI: "",
                    CENT_CLI_NO_UPDATE_CHECK: "",
                    XDG_CACHE_HOME: dir,
                    TEST_TTY: "1",
                    TEST_REQUESTS: requests,
                    TEST_NPM:
                        typeof manifest === "string"
                            ? manifest
                            : JSON.stringify({
                                  name: "@glink25/cent-cli",
                                  ...manifest,
                              }),
                    ...env,
                },
            },
        );
        assert.ifError(result.error);
        return result;
    };
    return { cache, requests, run };
}

test("reports the latest version and highlights using the npm cache", async (t) => {
    const { cache, requests, run } = await fixture(t);
    const first = run({
        version: nextVersion,
        centCliReleaseNotes: ["Updated widget documentation\u001b"],
    });
    assert.equal(first.status, 0);
    assert.match(first.stdout, /Widget API docs/);
    assert.ok(first.stderr.includes(`${version} → ${nextVersion}`));
    assert.match(first.stderr, /Updated widget documentation\n/);
    assert.match(first.stderr, /npm install -g @glink25\/cent-cli@latest/);
    assert.equal(run({ version }).stderr, first.stderr);
    assert.equal(
        await readFile(requests, "utf8"),
        "https://registry.npmjs.org/@glink25%2fcent-cli/latest\n",
    );

    await writeFile(cache, JSON.stringify({ checkedAt: 0 }));
    const withoutNotes = run({ version: nextVersion });
    assert.ok(
        withoutNotes.stderr.includes(
            `https://www.npmjs.com/package/@glink25/cent-cli/v/${nextVersion}`,
        ),
    );
    await writeFile(cache, "invalid cache");
    assert.equal(run({ version }).stderr, "");
});

test("skips update checks for machine output, CI, and opted-out runs", async (t) => {
    const { requests, run } = await fixture(t);
    const manifest = { version: nextVersion };
    const json = run(manifest, ["ledger", "query-bills", "--help", "--json"]);
    assert.equal(JSON.parse(json.stdout).command, "ledger query-bills");
    assert.equal(json.stderr, "");
    assert.equal(run(manifest, undefined, { TEST_TTY: "0" }).stderr, "");
    assert.equal(run(manifest, undefined, { CI: "true" }).stderr, "");
    assert.equal(
        run(manifest, undefined, { CENT_CLI_NO_UPDATE_CHECK: "1" }).stderr,
        "",
    );
    assert.equal(run(manifest, ["unknown"]).status, 1);
    await assert.rejects(readFile(requests), { code: "ENOENT" });
});

test("times out without changing command results and caches the failure", async (t) => {
    const { cache, requests, run } = await fixture(t);
    const first = run("timeout");
    assert.equal(first.status, 0);
    assert.equal(first.stderr, "");
    assert.match(first.stdout, /Usage: cent-cli/);
    assert.equal(run({ version: nextVersion }).stderr, "");
    assert.equal(
        (await readFile(requests, "utf8")).trim().split("\n").length,
        1,
    );
    await writeFile(
        cache,
        JSON.stringify({ checkedAt: Date.now() - 3_600_001 }),
    );
    assert.match(run({ version: nextVersion }).stderr, /update available/);
});
