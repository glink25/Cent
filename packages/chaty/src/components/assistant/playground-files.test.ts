import {
    callPlaygroundFiles,
    type PlaygroundFiles,
    parsePlaygroundFileUrl,
} from "@glink25/agent-core/playground/files";
import { expect, it } from "vitest";
import { fileFromReply } from "./file-download";

function conversationFiles() {
    let files: PlaygroundFiles = {};
    const call = (method: string, params = {}) =>
        callPlaygroundFiles(
            {
                read: () => files,
                update: (apply) => {
                    files = apply(files);
                },
            },
            { method, ...params },
        );

    return {
        call,
        files: () => files,
        write: (path: string, data: string | Blob | ArrayBuffer | Uint8Array) =>
            call("write", { path, data }),
    };
}

it("edits text through read and write without altering historical snapshots", async () => {
    const { call, files, write } = conversationFiles();
    const path = "draft/report.md";
    expect(write(path, "# 画板")).toEqual({ path });
    expect(call("list")).toEqual([{ path, bytes: 8 }]);
    const original = files();
    const text = call("read", { path }) as string;
    write(path, text.replace("画板", "Drawing"));
    expect(call("read", { path, range: { start: 2, end: 9 } })).toBe("Drawing");
    const updated = files();
    call("remove", { path });
    expect(call("list")).toEqual([]);

    const checkpoints = { original, updated };
    const file = fileFromReply(checkpoints, "original", path);
    expect(file?.name).toBe("report.md");
    expect(file?.type).toBe("text/markdown");
    expect(await file?.text()).toBe("# 画板");
    expect(await fileFromReply(checkpoints, "updated", path)?.text()).toBe(
        "# Drawing",
    );
    expect(fileFromReply(checkpoints, "other", path)).toBeUndefined();
    expect(fileFromReply(undefined, "original", path)).toBeUndefined();
});

it("stores arbitrary binary bytes without retaining mutable input", async () => {
    const { call, files, write } = conversationFiles();
    const bytes = new Uint8Array([42, 255, 0, 1, 42]);
    const path = "drawing.rawbin";
    write(path, bytes.subarray(1, 4));
    const checkpoint = files();
    bytes.fill(0);

    expect(await call("readBytes", { path })).toEqual(
        new Uint8Array([255, 0, 1]),
    );
    expect(() => call("read", { path })).toThrow("Binary file");
    write(path, new Uint8Array([3]).buffer);
    write("picture.png", new Blob([new Uint8Array([137, 80, 78, 71])]));
    write("text.md", "# hi");
    expect(await call("readBytes", { path: "text.md" })).toEqual(
        new TextEncoder().encode("# hi"),
    );
    const file = fileFromReply(
        { reply: structuredClone(checkpoint) },
        "reply",
        path,
    );
    expect(file?.type).toBe("application/octet-stream");
    expect(await file?.arrayBuffer()).toEqual(
        new Uint8Array([255, 0, 1]).buffer,
    );
    expect(
        fileFromReply({ reply: files() }, "reply", "picture.png")?.type,
    ).toBe("image/png");
});

it("shares the fs path grammar with links", () => {
    const { write } = conversationFiles();
    expect(parsePlaygroundFileUrl("chatyfile:///a/B-1_2.md")).toBe(
        "a/B-1_2.md",
    );
    for (const path of [
        "",
        "/report.md",
        "dir/../other",
        "dir//file",
        "dir/%2e%2e",
        "dir\\file",
        "hi?x",
        "hi#x",
        "constructor",
        "你.md",
    ]) {
        expect(() => write(path, "x")).toThrow();
        expect(parsePlaygroundFileUrl(`chatyfile:///${path}`)).toBeUndefined();
    }
    expect(parsePlaygroundFileUrl("chatyfile://host/file.md")).toBeUndefined();
});

it("counts bytes of text and binary towards file and conversation limits", () => {
    const { call, write } = conversationFiles();
    const limit = 5 * 1024 * 1024;
    const exactlyFiveMiB = "画".repeat(Math.floor(limit / 3)) + "ab";
    write("first", exactlyFiveMiB);
    write("second", new Uint8Array(limit));
    expect(() => write("first", exactlyFiveMiB + "x")).toThrow(
        "File size limit exceeded",
    );
    expect(() => write("second", new Uint8Array(limit + 1))).toThrow(
        "File size limit exceeded",
    );
    expect(() => write("third", "x")).toThrow(
        "Conversation file limit exceeded",
    );
    expect(call("list")).toEqual([
        { path: "first", bytes: limit },
        { path: "second", bytes: limit },
    ]);
});
