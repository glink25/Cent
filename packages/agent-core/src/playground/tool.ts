import { z } from "zod";
import {
    createTool,
    type History,
    type Tool,
    type ToolContext,
} from "../assistant";
import { parseWithSchema } from "../assistant/shared";
import { codeBindings, createCatalog } from "./catalog";
import { callPlaygroundFiles } from "./files";

function toErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function collectSessionFiles(
    history: History,
): Promise<Array<{ index: number; file: File }>> {
    const files = history.flatMap((msg) =>
        msg.role === "user" && msg.assets?.length ? msg.assets : [],
    );
    return files.map((file, i) => ({ index: i + 1, file }));
}

type BillPage = {
    items: unknown[];
    hasMore?: boolean;
    nextCursor?: string | null;
    returnedCount?: number;
};

export async function collectLedgerPages(
    args: unknown,
    invoke: (input: unknown) => Promise<unknown>,
    signal: AbortSignal,
): Promise<unknown> {
    const input = (args ?? {}) as Record<string, unknown>;
    if (input.limit !== undefined) return invoke(input);
    let page = (await invoke({ ...input, limit: 1000 })) as BillPage;
    const items = [...page.items];
    const cursors = new Set<string>();
    while (page.hasMore ?? Boolean(page.nextCursor)) {
        signal.throwIfAborted();
        if (!page.nextCursor || cursors.has(page.nextCursor))
            throw new Error(
                "Ledger query returned an incomplete or repeated cursor",
            );
        cursors.add(page.nextCursor);
        page = (await invoke({
            ...input,
            limit: 1000,
            cursor: page.nextCursor,
        })) as BillPage;
        for (const item of page.items) items.push(item);
    }
    return {
        ...page,
        items,
        ...("returnedCount" in page ? { returnedCount: items.length } : {}),
    };
}

export function createPlaygroundTool(
    begin?: (context: ToolContext) => {
        finish(context: ToolContext): Promise<unknown>;
        dispose(): void;
    },
): Tool {
    return createTool({
        name: "playground",
        label: "运行代码",
        exposure: { native: true, code: false },
        effect: "write",
        describe:
            "Execute JavaScript module code in a sandboxed worker. Supports getFile(index) for uploaded files in this conversation. " +
            "Also exposes an async `tools` object: call any other available tool as a function, e.g. `await tools.listSkills({})`. " +
            "Use this to compute data and pass it directly to tools. In Chaty conversations, fs provides async list, read, readBytes, write, and remove for persistent text and binary files. Read the playground skill to link to files in your reply. Return only the data the conversation needs.",
        argSchema: z.object({
            code: z
                .string()
                .min(1)
                .describe(
                    "JavaScript module source code. Must export default function.",
                ),
            args: z
                .array(z.unknown())
                .optional()
                .describe("Arguments passed to the default-exported function."),
        }),
        returnSchema: z.object({
            success: z.boolean(),
            result: z.unknown().optional(),
            error: z.string().optional(),
            change: z.unknown().optional(),
            terminal: z
                .object({ name: z.string(), value: z.unknown() })
                .optional(),
        }),
        handler: (async (
            arg: {
                code: string;
                args?: unknown[];
                timeoutMs?: number;
            },
            ctx: ToolContext,
        ) => {
            const { history, tools } = ctx;
            const allowWrites =
                Boolean(begin) ||
                ctx.resources?.get("cent:native-batch-write") === true;
            const lifetime = new AbortController();
            const executionContext = {
                ...ctx,
                signal: lifetime.signal,
                resources: begin
                    ? (ctx.resources ?? new Map<string, unknown>())
                    : new Map(ctx.resources),
                surface: "code" as const,
            };
            const transferable = await collectSessionFiles(history);

            const codeMode = ctx.toolMode === "code";
            const catalog = codeMode
                ? createCatalog(
                      tools,
                      allowWrites,
                      Boolean(ctx.playgroundFiles),
                  )
                : undefined;
            let terminal: { name: string; value: unknown } | undefined;
            let ending = false;
            let live = true;
            const callHost = async (
                name: string,
                params: unknown,
                signal: AbortSignal,
            ) => {
                signal.throwIfAborted();
                ctx.signal?.throwIfAborted();
                if (!live || ending)
                    throw new Error("Code execution has ended");
                if (name === "@playground/files" && ctx.playgroundFiles) {
                    const method = (params as { method?: unknown })?.method;
                    const finish =
                        codeMode &&
                        typeof method === "string" &&
                        [
                            "list",
                            "read",
                            "readBytes",
                            "write",
                            "remove",
                        ].includes(method)
                            ? ctx.reportToolActivity?.({
                                  name: "fs",
                                  path: `fs.${method}`,
                              })
                            : undefined;
                    try {
                        return await callPlaygroundFiles(
                            ctx.playgroundFiles,
                            params,
                        );
                    } finally {
                        finish?.();
                    }
                }
                if (
                    catalog &&
                    (name === "codemode.search" || name === "codemode.describe")
                ) {
                    const finish = ctx.reportToolActivity?.({
                        name,
                        path: name,
                    });
                    try {
                        return name === "codemode.search"
                            ? catalog.search(params)
                            : catalog.describe(params);
                    } finally {
                        finish?.();
                    }
                }
                const tool = catalog
                    ? catalog.methods.get(name)
                    : tools.find(
                          (candidate) =>
                              candidate.name === name &&
                              candidate.exposure?.code &&
                              (allowWrites || candidate.effect !== "write"),
                      );
                if (!tool || tool.name === "playground")
                    throw new Error(`Capability "${name}" is unavailable`);
                const finish = codeMode
                    ? ctx.reportToolActivity?.({ name: tool.name, path: name })
                    : undefined;
                try {
                    if (tool.endsTurn) ending = true;
                    const invoke = async (input: unknown) =>
                        parseWithSchema(
                            tool.returnSchema,
                            await tool.handler(
                                parseWithSchema(tool.argSchema, input) as never,
                                executionContext,
                            ),
                        );
                    const returns =
                        codeMode &&
                        ["query", "listLedgerObjects"].includes(tool.name)
                            ? await collectLedgerPages(params, invoke, signal)
                            : await invoke(params);
                    signal.throwIfAborted();
                    if (tool.endsTurn)
                        terminal = { name: tool.name, value: returns };
                    return returns;
                } catch (error) {
                    if (tool.endsTurn) ending = false;
                    if (!codeMode || signal.aborted || ctx.signal?.aborted)
                        throw error;
                    throw new Error(
                        `${name}: ${toErrorMessage(error)}. Use codemode.describe(${JSON.stringify(name)}) to check the contract if needed.`,
                    );
                } finally {
                    finish?.();
                }
            };

            const toolsPrelude = catalog
                ? codeBindings([
                      ...catalog.methods.keys(),
                      "codemode.search",
                      "codemode.describe",
                  ])
                : "const tools = Object.freeze(" +
                  "{" +
                  tools
                      .filter(
                          (tool) =>
                              tool.exposure?.code &&
                              (allowWrites || tool.effect !== "write"),
                      )
                      .map(
                          ({ name }) =>
                              `[${JSON.stringify(name)}]: params => globalThis.__CALL_HOST__(${JSON.stringify(name)}, params)`,
                      )
                      .join(",") +
                  "});";
            const filePrelude = ctx.playgroundFiles
                ? `const fileCall = (method, args) => globalThis.__CALL_HOST__("@playground/files", {method, ...args});
const fs = Object.freeze({
    list: () => fileCall("list"),
    read: (path, range) => fileCall("read", {path, range}),
    readBytes: (path) => fileCall("readBytes", {path}),
    write: (path, data) => fileCall("write", {path, data}),
    remove: (path) => fileCall("remove", {path})
});
`
                : "";
            const prelude =
                `const getFile = (index) => globalThis.__FROM_TRANSFER__.find(f => f.index === index)?.file;\n` +
                `${toolsPrelude}\n${filePrelude}`;

            const batch = begin?.(executionContext);
            const abort = () => lifetime.abort(ctx.signal?.reason);
            if (ctx.signal?.aborted) abort();
            else ctx.signal?.addEventListener("abort", abort, { once: true });
            try {
                const { runSafe } = await import("../sandbox/safe");
                const sanitized = arg.code
                    .trim()
                    .replace(/^```(?:javascript|js)?[ \t]*\r?\n|\s*```$/gi, "")
                    .replace(/;\s*$/, "")
                    .trim();
                // The module loader and Worker enforce a callable default export.
                // Parenthesized expressions and async function expressions also work.
                const source = codeMode
                    ? "export default (" + sanitized + ");"
                    : arg.code;
                const result = await runSafe({
                    code: prelude + "\n" + source,
                    args: arg.args,
                    timeout: arg.timeoutMs ?? 10000,
                    files: transferable,
                    signal: ctx.signal,
                    callHost,
                });
                live = false;
                ctx.signal?.throwIfAborted();
                return {
                    success: true,
                    result,
                    ...(terminal ? { terminal } : {}),
                    ...(batch ? { change: await batch.finish(ctx) } : {}),
                };
            } catch (error) {
                const message = toErrorMessage(error);
                const shadowed =
                    /Cannot access '([a-zA-Z_][a-zA-Z0-9_]*)' before initialization/.exec(
                        message,
                    )?.[1];
                const namespaceCollision =
                    catalog &&
                    shadowed &&
                    (shadowed === "codemode" ||
                        (shadowed === "fs" && ctx.playgroundFiles) ||
                        [...catalog.methods.keys()].some((path) =>
                            path.startsWith(shadowed + "."),
                        ));
                return {
                    success: false,
                    error: namespaceCollision
                        ? `${message}. Rename the local variable so it does not shadow the provided ${shadowed} namespace.`
                        : message,
                };
            } finally {
                live = false;
                ctx.signal?.removeEventListener("abort", abort);
                lifetime.abort();
                batch?.dispose();
            }
        }) as never,
    }) as Tool;
}

export const PlaygroundTool = createPlaygroundTool();
