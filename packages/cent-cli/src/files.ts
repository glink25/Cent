import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";

const chunkName = /^ledger-(0|[1-9][0-9]*)\.json$/;

export type FileState = { hash: string; mode: number; bytes: Buffer };
export const hash = (bytes: Buffer | string) =>
    createHash("sha256").update(bytes).digest("hex");

export function hasCode(error: unknown, code: string) {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === code
    );
}

export async function readRegular(
    path: string,
    maxBytes?: number,
): Promise<FileState> {
    if (!(await lstat(path)).isFile())
        throw new Error(`Expected a regular file: ${path}`);
    const handle = await open(
        path,
        constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
    try {
        const stat = await handle.stat();
        if (!stat.isFile()) throw new Error(`Expected a regular file: ${path}`);
        if (maxBytes !== undefined && stat.size > maxBytes)
            throw new Error("Attachment exceeds 5 MiB");
        const bytes = await handle.readFile();
        if (maxBytes !== undefined && bytes.length > maxBytes)
            throw new Error("Attachment exceeds 5 MiB");
        return { hash: hash(bytes), mode: stat.mode & 0o777, bytes };
    } finally {
        await handle.close();
    }
}

export async function bookFiles(dir: string) {
    const names = await readdir(dir);
    const chunks = names.flatMap((name) => {
        const match = chunkName.exec(name);
        if (match) {
            const index = Number(match[1]);
            if (!Number.isSafeInteger(index))
                throw new Error(`Invalid ledger chunk index: ${name}`);
            return [{ name, index }];
        }
        if (name.startsWith("ledger-") && name.endsWith(".json"))
            throw new Error(`Invalid ledger chunk name: ${name}`);
        return [];
    });
    chunks.sort((a, b) => a.index - b.index);
    if (!names.includes("meta.json"))
        throw new Error(
            "meta.json is missing. Select the local directory of a single Cent ledger.",
        );
    return chunks;
}

export function isBookFilename(name: string) {
    return name === "meta.json" || chunkName.test(name);
}
