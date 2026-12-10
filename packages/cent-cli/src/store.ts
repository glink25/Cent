import { lstat, realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import {
    creatorKey,
    readableBills,
    stripBillStorageFields,
} from "@/agent/data";
import type { AgentSnapshot } from "@/agent/operations";
import {
    type Action,
    createFullActions,
    denseStashes,
    diffMeta,
    type FullAction,
    mergeMeta,
    replayActions,
} from "@/database/stash";
import { BillCategories } from "@/ledger/category";
import type { Bill, GlobalMeta } from "@/ledger/type";
import {
    appendChunks,
    DEFAULT_CHUNK_SIZE,
    serializeStoreFile,
} from "@/tidal/file-format";
import { base64ToFile } from "@/utils/file";
import { bookFiles, type FileState, readRegular } from "./files";
import { checkIdle } from "./transaction";

const attachmentLimit = 5 * 1024 * 1024;

export type Viewer = string | number;

function parseFile(file: FileState, name: string): unknown {
    try {
        return JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(file.bytes),
        );
    } catch (cause) {
        throw new Error(`Invalid JSON in ${name}`, { cause });
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAction(value: unknown): value is FullAction<Bill> {
    if (
        !isRecord(value) ||
        typeof value.id !== "string" ||
        !Number.isFinite(value.timestamp)
    )
        return false;
    return value.type === "delete"
        ? typeof value.value === "string"
        : value.type === "update" &&
              isRecord(value.value) &&
              typeof value.value.id === "string";
}

export async function readBook(path: string) {
    const dir = await realpath(path).catch((error) => {
        if (error.code === "ENOENT")
            throw new Error(
                `Ledger directory does not exist: ${path}. Create a ledger in Cent first, or select an existing directory containing meta.json.`,
            );
        throw error;
    });
    await checkIdle(dir);
    const files = new Map<string, FileState>();
    const metaFile = await readRegular(join(dir, "meta.json")).catch(
        (error) => {
            if (error.code === "ENOENT")
                throw new Error(
                    `No meta.json in ${dir}. --dir must point to one ledger, not its parent folder. For example: --dir ./cent-test/dairy. In Cent folder sync, select ./cent-test and add a discovered ledger.`,
                );
            throw error;
        },
    );
    const chunks = await bookFiles(dir);
    files.set("meta.json", metaFile);
    const meta = parseFile(metaFile, "meta.json");
    if (!isRecord(meta)) throw new Error("Expected an object in meta.json");
    const entries: FullAction<Bill>[] = [];
    let tail: { start: number; entries: FullAction<Bill>[] } = {
        start: 0,
        entries: [],
    };
    for (const [position, { name, index }] of chunks.entries()) {
        if (index !== position * DEFAULT_CHUNK_SIZE)
            throw new Error(`Ledger chunk sequence is incomplete at ${name}`);
        const state = await readRegular(join(dir, name));
        files.set(name, state);
        const records = parseFile(state, name);
        if (!Array.isArray(records) || !records.every(isAction))
            throw new Error(`Expected Cent ledger actions in ${name}`);
        const max = DEFAULT_CHUNK_SIZE;
        if (
            records.length > max ||
            (position < chunks.length - 1 && records.length !== max)
        )
            throw new Error(`Invalid ledger chunk length: ${name}`);
        entries.push(...records);
        tail = { start: index, entries: records };
    }
    await checkIdle(dir);
    const { updates } = replayActions(entries);
    const bills = updates.map(({ value }) => stripBillStorageFields(value));
    return { dir, meta: meta as GlobalMeta, bills, files, tail, entries };
}

export type Book = Awaited<ReturnType<typeof readBook>>;

export function planFiles(
    book: Book,
    actions: Action<Bill>[],
    now = Date.now(),
) {
    const full = denseStashes(createFullActions(actions, now)).sort((a, b) =>
        a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const entries = full.filter((entry) => entry.type !== "meta");
    const ids = new Set(
        entries.map((entry) =>
            entry.type === "delete" ? entry.value : entry.value.id,
        ),
    );
    if (
        book.entries.some(
            (entry) =>
                entry.type !== "meta" &&
                entry.timestamp > now &&
                ids.has(entry.type === "delete" ? entry.value : entry.value.id),
        )
    )
        throw new Error(
            "A newer action exists for a target bill. Check the device clock and refresh the ledger.",
        );

    const changes = new Map<string, string>();
    if (entries.length) {
        for (const { path, content } of appendChunks(
            "ledger",
            book.tail.start,
            book.tail.entries,
            entries,
        ))
            changes.set(path, serializeStoreFile(content));
    }
    const meta = full.find((entry) => entry.type === "meta");
    if (meta) {
        const patch = diffMeta(book.meta, meta.metaValue, now);
        const content = mergeMeta(book.meta, patch);
        if (serializeStoreFile(content) !== serializeStoreFile(book.meta))
            changes.set("meta.json", serializeStoreFile(content));
    }
    return changes;
}

export function agentSnapshot(book: Book, viewer?: Viewer): AgentSnapshot {
    const bills = readableBills(book.bills);
    const viewerId = creatorKey(viewer);
    const names =
        viewerId === null ? {} : (book.meta.personal?.[viewerId]?.names ?? {});
    const ids = new Set(Object.keys(book.meta.personal ?? {}));
    for (const bill of bills) {
        const id = creatorKey(bill.creatorId);
        if (id !== null) ids.add(id);
    }
    if (viewerId !== null) ids.add(viewerId);
    return {
        bookId: basename(book.dir),
        bills,
        skippedCount: book.bills.length - bills.length,
        meta: {
            ...book.meta,
            categories: book.meta.categories ?? BillCategories,
        },
        members: [...ids].map((id) => ({
            id,
            displayName: Object.hasOwn(names, id) ? names[id] : null,
        })),
        viewerId,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        readAttachment: (bill, index) =>
            readAttachment(book.dir, bill.images?.[index]),
    };
}

async function readAttachment(
    dir: string,
    reference: string | File | undefined,
): Promise<Blob> {
    if (typeof reference !== "string")
        throw new Error("Attachment unavailable");
    if (reference.startsWith("data:")) {
        if (reference.length > Math.ceil(attachmentLimit / 3) * 4 + 4096)
            throw new Error("Attachment exceeds 5 MiB");
        return base64ToFile(reference);
    }
    let path = reference;
    if (/^[a-z]+:\/\//i.test(reference)) {
        const url = new URL(reference);
        if (
            url.protocol !== "s3:" &&
            (url.protocol !== "https:" ||
                !["raw.githubusercontent.com", "gitee.com"].includes(
                    url.hostname,
                ))
        )
            throw new Error(
                "Attachment has no supported local Cent asset reference",
            );
        path = url.pathname;
    }
    const match = /(?:^|\/)assets\/([^/]+)$/.exec(path);
    if (!match) throw new Error("Attachment has no local Cent asset reference");
    const name = /^[a-z]+:\/\//i.test(reference)
        ? decodeURIComponent(match[1])
        : match[1];
    if (name === "." || name === ".." || /[\\/\0:]/.test(name))
        throw new Error("Invalid local asset name");
    const assets = join(dir, "assets");
    if (!(await lstat(assets)).isDirectory())
        throw new Error("Expected a local assets directory");
    const { bytes } = await readRegular(join(assets, name), attachmentLimit);
    return new Blob([new Uint8Array(bytes)]);
}
