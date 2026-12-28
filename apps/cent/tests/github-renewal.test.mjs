// Run with node --test tests/github-renewal.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("GitHub renewal across suspension, restart, pagination and 401", async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "cent-auth-"));
    t.after(() => rmSync(dir, { recursive: true }));
    execFileSync("node_modules/.bin/esbuild", [
        "src/api/endpoints/github/login.ts",
        "src/tidal/github.ts",
        "--bundle",
        "--platform=node",
        "--format=cjs",
        "--tsconfig=tsconfig.app.json",
        '--define:import.meta.env.VITE_LOGIN_API_HOST="https://example.test"',
        "--outbase=src",
        "--outdir=" + dir,
    ]);
    const load = createRequire(import.meta.url);
    const { createLoginAPI } = load(join(dir, "api/endpoints/github/login.js"));
    const { createGithubSyncer } = load(join(dir, "tidal/github.js"));
    const storage = new Map();
    globalThis.localStorage = {
        getItem: (k) => storage.get(k),
        setItem: (k, v) => storage.set(k, v),
        removeItem: (k) => storage.delete(k),
    };
    globalThis.window = new EventTarget();
    let expired = 0;
    window.addEventListener("cent-github-expired", () => expired++);
    let now = 1000000000000;
    t.mock.method(Date, "now", () => now);
    let version = 0,
        reject = 0,
        failure = 0,
        pages = 0;
    const bundle = () => ({
        access_token: "a" + version,
        refresh_token: "r" + version,
        expires_in: 28800,
        refresh_token_expires_in: 15897600,
    });
    const seen = [];
    globalThis.fetch = async (url, options) => {
        if (url.includes("/refresh-token")) {
            assert.equal(JSON.parse(options.body).refreshToken, "r" + version);
            if (failure)
                return Response.json(
                    { error: "bad_refresh_token" },
                    { status: failure },
                );
            version++;
            return Response.json(bundle());
        }
        seen.push(new Headers(options.headers).get("authorization"));
        if (reject > 0) {
            reject--;
            return Response.json(
                { message: "Bad credentials" },
                { status: 401 },
            );
        }
        if (url.includes("/user/repos")) {
            pages++;
            if (pages === 1) now += 86400000;
            return Response.json([], {
                headers:
                    pages === 1
                        ? {
                              link: '<https://api.github.com/user/repos?page=2>; rel="next"',
                          }
                        : {},
            });
        }
        return Response.json({ login: "demo", id: 1 });
    };
    const callback = new URL("https://example.test");
    callback.searchParams.set("github_authorized", JSON.stringify(bundle()));
    storage.set(
        "_oauth_res",
        JSON.stringify({ type: "github", url: callback.href }),
    );
    const api = createLoginAPI();
    await api.afterLogin();
    const syncer = (entryName) =>
        createGithubSyncer({
            auth: api.getToken,
            repoPrefix: "cent",
            entryName,
        });
    const ledger = syncer("ledger"),
        zen = syncer("zen");
    await ledger.fetchAllStore();
    assert.deepEqual(seen, ["Bearer a0", "Bearer a1"]);
    now += 3 * 86400000;
    const otherTab = createLoginAPI();
    await otherTab.afterLogin();
    await Promise.all([
        ledger.fetchAllStore(),
        zen.fetchAllStore(),
        ...(navigator.locks ? [otherTab.getToken()] : []),
    ]);
    assert.equal(version, 2);
    assert.equal((await otherTab.getToken("a1")).accessToken, "a2");
    assert.deepEqual(seen.slice(-2), ["Bearer a2", "Bearer a2"]);
    reject = 1;
    await ledger.getAsset(
        "https://raw.githubusercontent.com/a/b/HEAD/asset",
        "a/b",
    );
    assert.deepEqual(seen.slice(-2), ["Bearer a2", "Bearer a3"]);
    reject = 2;
    await assert.rejects(ledger.fetchAllStore());
    assert.equal(version, 4);
    for (const days of [7, 150]) {
        now += days * 86400000;
        const restored = createLoginAPI();
        await restored.afterLogin();
        await restored.getToken();
    }
    assert.equal(version, 6);
    now += 8 * 3600000;
    const network = globalThis.fetch;
    globalThis.fetch = async () => {
        throw new TypeError("offline");
    };
    await assert.rejects(api.getToken(), /offline/);
    assert.equal(expired, 0);
    globalThis.fetch = network;
    for (failure of [429, 502, 400]) {
        await assert.rejects(api.getToken());
        assert.equal(expired, failure === 400 ? 1 : 0);
    }
});
