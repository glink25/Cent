import {
    lstat,
    mkdir,
    open,
    realpath,
    rename,
    rm,
    unlink,
} from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import {
    bookFiles,
    type FileState,
    hasCode,
    hash,
    isBookFilename,
    readRegular,
} from "./files";

const lockName = ".cent-cli-write";
const ownerFile = "owner.json";
const manifestFile = "manifest.json";

type Entry = { name: string; before: string | null; after: string };

async function exists(path: string) {
    try {
        return await lstat(path);
    } catch (error) {
        if (!hasCode(error, "ENOENT")) throw error;
        return undefined;
    }
}

export async function checkIdle(dir: string) {
    if (await exists(join(dir, lockName)))
        throw new Error(
            "A Cent CLI write is active or interrupted. If interrupted, use recover.",
        );
}

async function save(path: string, data: string | Buffer, mode = 0o600) {
    const file = await open(path, "wx", mode);
    try {
        await file.writeFile(data);
        await file.chmod(mode);
        await file.sync();
    } finally {
        await file.close();
    }
}

async function syncDirectory(path: string) {
    if (process.platform === "win32") return;
    const dir = await open(path, "r");
    try {
        await dir.sync();
    } catch (error) {
        if (!hasCode(error, "EINVAL") && !hasCode(error, "ENOTSUP"))
            throw error;
    } finally {
        await dir.close();
    }
}

async function readIfPresent(path: string) {
    try {
        return await readRegular(path);
    } catch (error) {
        if (!hasCode(error, "ENOENT")) throw error;
        return undefined;
    }
}

async function verifyBook(dir: string, expected: Map<string, FileState>) {
    const names = [
        "meta.json",
        ...(await bookFiles(dir)).map(({ name }) => name),
    ];
    if (names.length !== expected.size)
        throw new Error(
            "Ledger files changed during the operation. Refresh the ledger and retry.",
        );
    for (const name of names) {
        const file = await readRegular(join(dir, name));
        if (expected.get(name)?.hash !== file.hash)
            throw new Error(
                `Ledger file changed during the operation: ${name}`,
            );
    }
}

async function states(dir: string, entries: Entry[]) {
    return Promise.all(
        entries.map(async (entry) => {
            const current =
                (await readIfPresent(join(dir, entry.name)))?.hash ?? null;
            if (current !== entry.before && current !== entry.after)
                throw new Error(
                    `Recovery conflict in ${entry.name}. Preserve the ledger and ${lockName} for manual resolution.`,
                );
            return current;
        }),
    );
}

async function rollback(dir: string, lock: string, entries: Entry[]) {
    const current = await states(dir, entries);
    for (const [index, entry] of entries.entries()) {
        if (current[index] === entry.before) continue;
        const dest = join(dir, entry.name);
        if ((await readIfPresent(dest))?.hash !== entry.after)
            throw new Error(`Recovery conflict in ${entry.name}`);
        if (entry.before === null) {
            await unlink(dest);
        } else {
            const backup = join(lock, `before-${entry.name}`);
            if ((await readRegular(backup)).hash !== entry.before)
                throw new Error(`Invalid Cent CLI backup for ${entry.name}`);
            await rename(backup, dest);
        }
    }
    await syncDirectory(dir);
}

export async function commit(
    dir: string,
    expected: Map<string, FileState>,
    changes: Map<string, string>,
) {
    if (!changes.size) return;
    const lock = join(dir, lockName);
    try {
        await mkdir(lock, { mode: 0o700 });
    } catch (error) {
        if (hasCode(error, "EEXIST")) await checkIdle(dir);
        throw error;
    }
    const replaced: Entry[] = [];
    let cleanup = true;
    const entries: Entry[] = [];
    try {
        await save(
            join(lock, ownerFile),
            JSON.stringify({ pid: process.pid, host: hostname() }),
        );
        for (const [name, content] of changes) {
            const previous = expected.get(name);
            const after = hash(content);
            if (previous?.hash === after) continue;
            entries.push({ name, before: previous?.hash ?? null, after });
            if (previous)
                await save(
                    join(lock, `before-${name}`),
                    previous.bytes,
                    previous.mode,
                );
            await save(
                join(lock, `after-${name}`),
                content,
                previous?.mode ?? 0o600,
            );
        }
        const manifest = join(lock, manifestFile);
        await save(`${manifest}.next`, JSON.stringify(entries));
        await rename(`${manifest}.next`, manifest);
        await syncDirectory(lock);
        await syncDirectory(dir);
        await verifyBook(dir, expected);
        for (const entry of entries) {
            const dest = join(dir, entry.name);
            const current = (await readIfPresent(dest))?.hash ?? null;
            if (current !== entry.before)
                throw new Error(
                    `Ledger file changed during the operation: ${entry.name}`,
                );
            await rename(join(lock, `after-${entry.name}`), dest);
            replaced.push(entry);
        }
        await syncDirectory(dir);
    } catch (error) {
        if (replaced.length) {
            try {
                await rollback(dir, lock, replaced);
            } catch (cause) {
                cleanup = false;
                throw new Error(
                    `Write could not be rolled back. Run cent-cli recover after resolving the conflict: ${String(cause)}`,
                    { cause: error },
                );
            }
        }
        throw error;
    } finally {
        if (cleanup) await rm(lock, { recursive: true, force: true });
    }
}

function processExists(pid: number) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        if (hasCode(error, "ESRCH")) return false;
        throw error;
    }
}

function isDigest(input: unknown) {
    return typeof input === "string" && /^[0-9a-f]{64}$/.test(input);
}

export async function recover(path: string) {
    const dir = await realpath(path);
    const lock = join(dir, lockName);
    const state = await exists(lock);
    if (!state) return { status: "idle" };
    if (!state.isDirectory())
        throw new Error("Invalid Cent CLI transaction directory");
    const owner = await readIfPresent(join(lock, ownerFile));
    if (!owner)
        throw new Error(
            `Missing Cent CLI transaction owner. Check that no CLI is writing before inspecting ${lock}.`,
        );
    const { pid, host } = JSON.parse(owner.bytes.toString("utf8"));
    if (
        !Number.isSafeInteger(pid) ||
        pid <= 0 ||
        host !== hostname() ||
        processExists(pid)
    )
        throw new Error(
            "The transaction owner is active or cannot be verified on this device.",
        );

    const recovery = join(lock, "recovery");
    // Exclusive even when two recovery commands start at once.
    try {
        await mkdir(recovery, { mode: 0o700 });
    } catch (error) {
        if (hasCode(error, "EEXIST"))
            throw new Error(
                `Recovery is active or interrupted. Check that no CLI is recovering before inspecting ${recovery}.`,
            );
        throw error;
    }
    try {
        const stored = await readIfPresent(join(lock, manifestFile));
        if (!stored) {
            await rm(lock, { recursive: true });
            return { status: "rolled-back" };
        }
        const entries: Entry[] = JSON.parse(stored.bytes.toString("utf8"));
        if (
            !Array.isArray(entries) ||
            !entries.every(
                (entry) =>
                    entry &&
                    typeof entry.name === "string" &&
                    isBookFilename(entry.name) &&
                    (entry.before === null || isDigest(entry.before)) &&
                    isDigest(entry.after),
            ) ||
            new Set(entries.map(({ name }) => name)).size !== entries.length
        )
            throw new Error("Invalid Cent CLI transaction manifest");
        const current = await states(dir, entries);
        const complete = entries.every(
            ({ after }, index) => current[index] === after,
        );
        if (!complete) await rollback(dir, lock, entries);
        await rm(lock, { recursive: true });
        return { status: complete ? "applied" : "rolled-back" };
    } catch (error) {
        await rm(recovery, { recursive: true, force: true });
        throw error;
    }
}
