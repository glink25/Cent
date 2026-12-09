import { createHash } from "node:crypto";
import { readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { patchActions } from "@/agent/change-plan";
import { createMutationTools } from "@/agent/mutation-rules";
import type { StashStorage } from "@/database/stash";
import type { Bill } from "@/ledger/type";
import { createTidal } from "@/tidal";
import { createWebDAVSyncer, type TidalFileClient } from "@/tidal/web-dav";

export function openLedger(dir: string) {
    const collections = new Map<string, Map<string, any>>();
    const values = new Map<string, unknown>();
    const storage = {
        createArrayableStorage(name: string) {
            const items = collections.get(name) ?? new Map();
            collections.set(name, items);
            return {
                async put(...records: { id: string }[]) {
                    for (const item of records) items.set(item.id, item);
                },
                async delete(...ids: string[]) {
                    for (const id of ids) items.delete(id);
                },
                async clear() {
                    items.clear();
                },
                async toArray() {
                    // IndexedDB enumerates these stores by their primary key.
                    return [...items.keys()].sort().map((id) => items.get(id));
                },
            };
        },
        createStorage(name: string) {
            return {
                async getValue() {
                    return values.get(name);
                },
                async setValue(value: unknown) {
                    values.set(name, value);
                },
            };
        },
    } as StashStorage;

    const client = {
        async createDirectory() {},
        async getDirectoryContents(path: string) {
            return Promise.all(
                (await readdir(dir, { withFileTypes: true }))
                    .filter((entry) => entry.isFile())
                    .map(async ({ name }) => {
                        const data = await readFile(join(dir, name));
                        return {
                            filename: `/${path}/${name}`,
                            type: "file",
                            size: data.length,
                            etag: createHash("sha256")
                                .update(data)
                                .digest("hex"),
                        };
                    }),
            );
        },
        getFileContents: (path: string) =>
            readFile(join(dir, basename(path)), "utf8"),
        putFileContents: (path: string, contents: string) =>
            writeFile(join(dir, basename(path)), contents),
        deleteFile: (path: string) => unlink(join(dir, basename(path))),
    } as TidalFileClient;
    const book = "book";
    const tidal = createTidal<Bill>({
        entryName: "ledger",
        storageFactory: () => storage,
        syncerFactory: () => createWebDAVSyncer({ remoteUrl: "" }, client),
    });
    return {
        init: () => tidal.init(book),
        items: () => tidal.getAllItems(book),
        meta: () => tidal.getMeta(book),
        async import(input: unknown, viewer: number) {
            const tools = createMutationTools({
                async proposeChange(_ctx, _resource, _operation, prepare) {
                    const data = {
                        meta: await tidal.getMeta(book),
                        bills: await tidal.getAllItems(book),
                        viewer,
                    };
                    const { patches } = await prepare(data);
                    await tidal.batch(book, patchActions(data.meta, patches));
                },
            });
            const tool = tools.find(({ name }) => name === "importBills")!;
            await tool.handler(tool.argSchema!.parse(input), {
                tools,
                history: [],
            });
            await tidal.sync()[0];
        },
    };
}
