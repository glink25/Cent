import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto, { createHash } from "node:crypto";
import {
    cp,
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    rm,
    symlink,
    writeFile,
} from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { hostname, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = resolve(root, "dist/cent-cli.mjs");
const time = 1767225600000;
const bill = { type: "expense", amount: 125000, time, categoryId: "food" };
const meta = { baseCurrency: "CNY", untouched: { native: true } };
const pretty = (value) => JSON.stringify(value, null, 2);
const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+im5sAAAAASUVORK5CYII=",
    "base64",
);
const digest = (data) => createHash("sha256").update(data).digest("hex");

async function fixture(t) {
    const dir = await mkdtemp(join(tmpdir(), "cent-cli-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await writeFile(join(dir, "meta.json"), pretty(meta));
    return dir;
}

function call(dir, command, input, { flags = [], preload, env, fail } = {}) {
    const args = [
        ...(preload ? ["--import", preload] : []),
        cli,
        ...command.split(" "),
    ];
    if (dir) args.push("--dir", dir);
    args.push(...flags);
    if (input !== undefined) args.push("--input", "-");
    const child = spawnSync(process.execPath, args, {
        input: input === undefined ? undefined : JSON.stringify(input),
        encoding: "utf8",
        env: env ?? process.env,
    });
    if (fail) {
        assert.equal(child.status, 1, child.stderr);
        assert.equal(child.stdout, "");
        assert.match(child.stderr, fail);
        return;
    }
    assert.equal(child.status, 0, child.stderr);
    return child.stdout.trim().startsWith("{") ||
        child.stdout.trim().startsWith("[")
        ? JSON.parse(child.stdout)
        : child.stdout;
}

function entry(id, timestamp = 1, source = bill, creatorId = 42) {
    return {
        type: "update",
        value: { ...source, id, creatorId },
        id: `action-${id}-${timestamp}`,
        timestamp,
    };
}

test("replays Web actions, paginates across processes, and reads local attachments", async (t) => {
    const dir = await fixture(t);
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "assets", "ticket.png"), png);
    await writeFile(
        join(dir, "ledger-0.json"),
        pretty([
            entry("deleted", 1),
            entry("a", 1, {
                ...bill,
                images: ["cent/ledger/assets/ticket.png"],
            }),
            { type: "delete", id: "d", value: "deleted", timestamp: 2 },
            entry("b", 3, { ...bill, time: time + 1, amount: 23500 }, "me"),
        ]),
    );
    const page = call(dir, "ledger query-bills", {
        limit: 1,
        fields: ["id", "creatorId", "attachments"],
    });
    assert.equal(page.nextOffset, 1);
    assert.equal(page.statistics.expense, 148500);
    assert.deepEqual(page.items, [
        { id: "a", creatorId: "42", attachments: [{ id: "0" }] },
    ]);
    assert.equal(
        call(dir, "ledger query-bills", { limit: 1, offset: 1 }).items[0].id,
        "b",
    );
    assert.equal(
        call(dir, "ledger aggregate-bills", { groupBy: "creator" }).groups
            .length,
        2,
    );
    assert.match(call(dir, "list"), /12\.5000 CNY/);
    assert.equal(
        call(dir, "attachments read-bill-image", {
            billId: "a",
            attachmentId: "0",
        }).data,
        png.toString("base64"),
    );
    await rm(join(dir, "assets", "ticket.png"));
    await writeFile(join(dir, "out.png"), png);
    await symlink(join(dir, "out.png"), join(dir, "assets", "ticket.png"));
    call(
        dir,
        "attachments read-bill-image",
        { billId: "a", attachmentId: "0" },
        { fail: /regular file/ },
    );
});

test("core: preview is read-only and writes share Web validation", async (t) => {
    const dir = await fixture(t);
    const viewer = ["--viewer-id", "me"];
    const apply = { flags: [...viewer, "--apply"] };
    const input = { items: [bill] };
    const preview = call(dir, "ledger import-bills", input, { flags: viewer });
    assert.equal(preview.status, "preview");
    assert.deepEqual(await readdir(dir), ["meta.json"]);
    call(
        dir,
        "ledger import-bills",
        { items: [{ ...bill, categoryId: "missing" }] },
        { ...apply, fail: /Invalid category/ },
    );
    const added = call(dir, "ledger import-bills", input, apply);
    const id = added.recordIds[0];
    assert.notEqual(id, preview.recordIds[0]);
    assert.equal(call(dir, "ledger query-bills").items[0].creatorId, "me");
    call(
        dir,
        "ledger modify-bills",
        { action: "delete", ids: [id] },
        { flags: ["--viewer-id", "other"], fail: /not editable/ },
    );
    call(
        dir,
        "ledger modify-bills",
        { action: "update", items: [{ id, fields: { comment: "Fixed" } }] },
        apply,
    );
    assert.equal(call(dir, "ledger query-bills").items[0].comment, "Fixed");
    call(dir, "ledger modify-bills", { action: "delete", ids: [id] }, apply);
    assert.deepEqual(call(dir, "ledger query-bills").items, []);
});

test("widgets are stored without running", async (t) => {
    const dir = await fixture(t);
    const apply = { flags: ["--viewer-id", "me", "--apply"] };
    const code =
        "/**\n * @widget-api 2.0\n * @name Demo\n * @permissions storage\n */\nthrow new Error('never run in CLI');";
    const widget = call(
        dir,
        "widgets modify-widget",
        { action: "create", code },
        apply,
    );
    assert.equal(widget.widgetValidation, "static");
    const widgetId = widget.recordIds[0];
    call(
        dir,
        "widgets modify-widget",
        {
            action: "update",
            id: widgetId,
            settings: { label: "updated" },
            storage: { state: 1 },
        },
        apply,
    );
    call(
        dir,
        "ledger edit-metadata",
        { resource: "homeWidgets", value: [widgetId] },
        apply,
    );
    assert.deepEqual(call(dir, "widgets list", { id: widgetId }).settings, {
        label: "updated",
    });
    assert.equal(
        call(dir, "ledger list-objects", { kind: "widgets", limit: 1 }).items
            .length,
        1,
    );
    call(
        dir,
        "widgets modify-widget",
        { action: "delete", id: widgetId },
        apply,
    );
    const after = JSON.parse(await readFile(join(dir, "meta.json"), "utf8"));
    assert.deepEqual(after.personal.me.homeWidgets, []);
    assert.deepEqual(after.widgets, []);
    assert.deepEqual(after.untouched, meta.untouched);
});

test("core: CLI and Web Tidal produce identical chunks and metadata at a split", async (t) => {
    const dir = await fixture(t);
    const web = await mkdtemp(join(tmpdir(), "cent-web-"));
    t.after(() => rm(web, { recursive: true, force: true }));
    const full = Array.from({ length: 1000 }, (_, index) =>
        entry(`old-${index}`),
    );
    await writeFile(join(dir, "ledger-0.json"), pretty(full));
    await writeFile(
        join(dir, "ledger-1000.json"),
        pretty(full.slice(0, 999).map((row, index) => entry(`tail-${index}`))),
    );
    await writeFile(join(dir, "zen-0.json"), "preserve exactly\n");
    await cp(dir, web, { recursive: true });

    const harness = await build({
        absWorkingDir: root,
        entryPoints: ["test/web-ledger.ts"],
        platform: "node",
        format: "esm",
        bundle: true,
        write: false,
        alias: { "@": resolve(root, "../../apps/cent/src") },
        plugins: [
            {
                name: "unused-http-proxy",
                setup(builder) {
                    builder.onResolve(
                        { filter: /^@\/utils\/fetch-proxy$/ },
                        () => ({
                            path: "fetch-proxy",
                            namespace: "web-test",
                        }),
                    );
                    builder.onLoad(
                        { filter: /.*/, namespace: "web-test" },
                        () => ({
                            contents:
                                "export function registerProxy() { throw new Error('Unexpected network'); }",
                        }),
                    );
                },
            },
        ],
    });
    const webModule = pathToFileURL(join(web, "test-web.mjs"));
    await writeFile(webModule, harness.outputFiles[0].contents);
    const preload = new URL("fixed.mjs", webModule);
    const fixed = `import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
let id = 0;
const fixedId = () => "00000000-0000-4000-8000-" + String(++id).padStart(12, "0");
crypto.randomUUID = fixedId;
globalThis.crypto.randomUUID = fixedId;
Date.now = () => ${time + 1};
syncBuiltinESMExports();`;
    await writeFile(preload, fixed);

    const input = {
        items: [bill, { ...bill, comment: "Two" }],
        meta: { tags: [{ id: "business", name: "Business" }] },
    };
    call(dir, "ledger import-bills", input, {
        flags: ["--viewer-id-number", "42", "--apply"],
        preload: preload.href,
    });
    const oldNow = Date.now;
    const oldUuid = crypto.randomUUID;
    const oldGlobalUuid = globalThis.crypto.randomUUID;
    try {
        await import(preload.href);
        const { openLedger } = await import(webModule.href);
        const ledger = openLedger(web);
        await ledger.init();
        await ledger.import(input, 42);
        const reopened = openLedger(dir);
        await reopened.init();
        const rows = await reopened.items();
        assert.equal(rows.length, 2001);
        assert.equal(
            rows.find(({ comment }) => comment === "Two").creatorId,
            42,
        );
    } finally {
        Date.now = oldNow;
        crypto.randomUUID = oldUuid;
        globalThis.crypto.randomUUID = oldGlobalUuid;
        syncBuiltinESMExports();
    }
    for (const name of [
        "ledger-0.json",
        "ledger-1000.json",
        "ledger-2000.json",
        "meta.json",
        "zen-0.json",
    ])
        assert.deepEqual(
            await readFile(join(dir, name)),
            await readFile(join(web, name)),
            name,
        );
    assert.equal(
        JSON.parse(await readFile(join(dir, "ledger-1000.json"), "utf8"))
            .length,
        1000,
    );
});

test("core: invalid chunks block writes and interrupted commits roll back without overwriting conflicts", async (t) => {
    const dir = await fixture(t);
    const apply = { flags: ["--viewer-id", "me", "--apply"] };
    await writeFile(join(dir, "ledger-1000.json"), "[]");
    call(
        dir,
        "ledger import-bills",
        { items: [bill] },
        { ...apply, fail: /incomplete/ },
    );
    await rm(join(dir, "ledger-1000.json"));
    assert.equal(await readFile(join(dir, "meta.json"), "utf8"), pretty(meta));
    const lock = join(dir, ".cent-cli-write");
    await mkdir(lock);
    await writeFile(
        join(lock, "owner.json"),
        JSON.stringify({ pid: 2147483647, host: hostname() }),
    );
    const changed = pretty({ ...meta, baseCurrency: "EUR" });
    await writeFile(join(lock, "before-meta.json"), pretty(meta));
    await writeFile(join(dir, "meta.json"), changed);
    await writeFile(
        join(lock, "manifest.json"),
        JSON.stringify([
            {
                name: "meta.json",
                before: digest(pretty(meta)),
                after: digest(changed),
            },
            {
                name: "ledger-0.json",
                before: null,
                after: digest(pretty([entry("new")])),
            },
        ]),
    );
    call(dir, "ledger query-bills", {}, { fail: /active or interrupted/ });
    await writeFile(
        join(dir, "ledger-0.json"),
        pretty([entry("someone-else")]),
    );
    call(dir, "recover", undefined, { fail: /Recovery conflict/ });
    assert.equal(await readFile(join(dir, "meta.json"), "utf8"), changed);
    await rm(join(dir, "ledger-0.json"));
    assert.deepEqual(call(dir, "recover"), { status: "rolled-back" });
    assert.equal(await readFile(join(dir, "meta.json"), "utf8"), pretty(meta));
});

test("core: detects external edits and rolls back a failed multi-file write", async (t) => {
    const dir = await fixture(t);
    const preload = join(dir, "before-replace.mjs");
    const input = {
        items: [bill],
        meta: { tags: [{ id: "new", name: "New" }] },
    };
    const flags = ["--viewer-id", "me", "--apply"];
    await writeFile(
        preload,
        `import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
const rename = fs.rename;
fs.rename = async (from, to) => {
    if (from.endsWith("manifest.json.next"))
        await fs.writeFile(${JSON.stringify(join(dir, "meta.json"))}, '{"external":true}');
    return rename(from, to);
};
syncBuiltinESMExports();`,
    );
    call(dir, "ledger import-bills", input, {
        flags,
        preload: pathToFileURL(preload).href,
        fail: /changed during the operation/,
    });
    assert.equal(
        await readFile(join(dir, "meta.json"), "utf8"),
        '{"external":true}',
    );
    assert.deepEqual(await readdir(dir), ["before-replace.mjs", "meta.json"]);
    await writeFile(
        preload,
        `import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
const rename = fs.rename;
fs.rename = async (from, to) => {
    if (from.endsWith("after-meta.json")) throw new Error("simulated write failure");
    return rename(from, to);
};
syncBuiltinESMExports();`,
    );
    call(dir, "ledger import-bills", input, {
        flags,
        preload: pathToFileURL(preload).href,
        fail: /simulated write failure/,
    });
    assert.equal(
        await readFile(join(dir, "meta.json"), "utf8"),
        '{"external":true}',
    );
    assert.deepEqual(await readdir(dir), ["before-replace.mjs", "meta.json"]);
});

test("installs one skill into each selected user directory", async (t) => {
    const home = await fixture(t);
    const env = {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        CLAUDE_CONFIG_DIR: join(home, "claude"),
    };
    const install = (target, extra = []) =>
        call(undefined, "skill install", undefined, {
            flags: [...target, ...extra],
            env,
        });
    const codex = install(["--agent", "codex"]);
    assert.equal(codex.path, join(home, ".agents/skills/cent/SKILL.md"));
    assert.equal(install(["--agent", "codex"]).status, "unchanged");
    const claude = install(["--agent", "claude-code"]);
    assert.equal(claude.path, join(home, "claude/skills/cent/SKILL.md"));
    const customTarget = ["--skills-dir", join(home, "custom")];
    const custom = install(customTarget);
    const source = await readFile(codex.path, "utf8");
    assert.equal(await readFile(claude.path, "utf8"), source);
    await writeFile(custom.path, "local changes");
    call(undefined, "skill install", undefined, {
        flags: customTarget,
        env,
        fail: /--force/,
    });
    assert.equal(install(customTarget, ["--force"]).status, "updated");
    assert.equal(await readFile(custom.path, "utf8"), source);
});

test("explains parent folders and accepts empty named ledgers", async (t) => {
    const parent = await mkdtemp(join(tmpdir(), "cent-test-"));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const ledger = join(parent, "dairy");
    await mkdir(ledger);
    await writeFile(join(ledger, "meta.json"), "{}");
    assert.equal(call(ledger, "ledger query-bills", {}).matchedCount, 0);
    call(parent, "list", undefined, {
        fail: /--dir must point to one ledger, not its parent folder/,
    });
    call(join(parent, "missing"), "list", undefined, {
        fail: /Ledger directory does not exist/,
    });
    assert.match(call(undefined, "--help"), /cent-test\/dairy/);
});
