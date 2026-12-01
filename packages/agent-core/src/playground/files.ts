import { z } from "zod";

export type PlaygroundFiles = Readonly<Record<string, string | Blob>>;

const fileLimit = 5 * 1024 * 1024;
const directoryLimit = 10 * 1024 * 1024;
const fileCountLimit = 64;
const encoder = new TextEncoder();
const bytes = (value: string | Blob) =>
    typeof value === "string" ? encoder.encode(value).byteLength : value.size;
const filePath = z
    .string()
    .max(240)
    .refine((value) =>
        value
            .split("/")
            .every(
                (part) =>
                    /^[a-zA-Z0-9_.-]+$/.test(part) &&
                    part !== "." &&
                    part !== ".." &&
                    !Object.hasOwn(Object.prototype, part),
            ),
    );

export function parsePlaygroundFileUrl(url: string): string | undefined {
    const prefix = "chatyfile:///";
    if (!url.startsWith(prefix)) return;
    const result = filePath.safeParse(url.slice(prefix.length));
    if (result.success) return result.data;
}

const range = z
    .object({
        start: z.number().int().nonnegative(),
        end: z.number().int().nonnegative().optional(),
    })
    .refine(({ start, end }) => end === undefined || end >= start);
const fileCall = z.discriminatedUnion("method", [
    z.object({ method: z.literal("list") }),
    z.object({
        method: z.literal("read"),
        path: filePath,
        range: range.optional(),
    }),
    z.object({ method: z.literal("readBytes"), path: filePath }),
    z.object({
        method: z.literal("write"),
        path: filePath,
        data: z.union([
            z.string(),
            z.instanceof(Blob),
            z.instanceof(ArrayBuffer),
            z.instanceof(Uint8Array),
        ]),
    }),
    z.object({ method: z.literal("remove"), path: filePath }),
]);

/** Supplied by the conversation owner. Updates apply to its current snapshot. */
export type PlaygroundFileStore = {
    read(): PlaygroundFiles;
    update(apply: (files: PlaygroundFiles) => PlaygroundFiles): void;
};

export function callPlaygroundFiles(
    store: PlaygroundFileStore,
    input: unknown,
) {
    const call = fileCall.parse(input);
    if (call.method === "list") {
        return Object.entries(store.read())
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([path, value]) => ({ path, bytes: bytes(value) }));
    }
    if (call.method === "read" || call.method === "readBytes") {
        const value = store.read()[call.path];
        if (value === undefined) throw new Error("File not found");
        if (call.method === "readBytes")
            return typeof value === "string"
                ? encoder.encode(value)
                : value.arrayBuffer().then((buffer) => new Uint8Array(buffer));
        if (typeof value !== "string")
            throw new Error("Binary file: use fs.readBytes(path)");
        return value.slice(call.range?.start, call.range?.end);
    }
    if (call.method === "remove") {
        store.update((files) => {
            if (!Object.hasOwn(files, call.path))
                throw new Error("File not found");
            const next = { ...files };
            delete next[call.path];
            return next;
        });
        return { path: call.path };
    }

    const { data } = call;
    if (typeof data === "string" && data.length > fileLimit)
        throw new Error("File size limit exceeded");
    const size =
        typeof data === "string" || data instanceof Blob
            ? bytes(data)
            : data.byteLength;
    if (size > fileLimit) throw new Error("File size limit exceeded");
    const value =
        typeof data === "string" || data instanceof Blob
            ? data
            : new Blob([data]);
    store.update((files) => {
        if (value === files[call.path]) return files;
        const next = { ...files, [call.path]: value };
        const values = Object.values(next);
        if (
            values.length > fileCountLimit ||
            values.reduce((total, item) => total + bytes(item), 0) >
                directoryLimit
        )
            throw new Error("Conversation file limit exceeded");
        return next;
    });
    return { path: call.path };
}
