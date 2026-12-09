import { z } from "zod";
import { createTool, type Tool, type ToolContext } from "../assistant";
import { parseWithSchema } from "../assistant/shared";
import { codeBindings, createCatalog } from "./catalog";
import { callPlaygroundFiles } from "./files";

function toErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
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

export function createCodeModeTool(
    begin?: (context: ToolContext) => {
        finish(context: ToolContext): Promise<unknown>;
        dispose(): void;
    },
): Tool {
    return createTool({
        name: "codemode",
        codeBatchWrites: Boolean(begin),
        label: "运行代码",
        exposure: { native: true, code: false },
        effect: "write",
        describe: "Run one JavaScript async function in Code Mode.",
        argSchema: z.strictObject({
            code: z
                .string()
                .min(1)
                .describe(
                    "JavaScript function expression, for example async () => { return 42; }.",
                ),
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
            },
            ctx: ToolContext,
        ) => {
            const { tools } = ctx;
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
                toolMode: "code" as const,
            };
            const catalog = createCatalog(
                tools,
                allowWrites,
                Boolean(ctx.playgroundFiles),
                Boolean(ctx.authorizeTool),
            );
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
                    name === "codemode.search" ||
                    name === "codemode.describe"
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
                const tool = catalog.methods.get(name);
                if (!tool)
                    throw new Error(
                        `Capability "${name}" is unavailable. Use codemode.search() or the advertised capability index to find a supported method.`,
                    );
                const finish = ctx.reportToolActivity?.({
                    name: tool.name,
                    path: name,
                });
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
                    const returns = ["query", "listLedgerObjects"].includes(
                        tool.name,
                    )
                        ? await collectLedgerPages(params, invoke, signal)
                        : await invoke(params);
                    signal.throwIfAborted();
                    if (tool.endsTurn)
                        terminal = { name: tool.name, value: returns };
                    return returns;
                } catch (error) {
                    if (tool.endsTurn) ending = false;
                    if (signal.aborted || ctx.signal?.aborted) throw error;
                    throw new Error(
                        `${name}: ${toErrorMessage(error)}. Use codemode.describe(${JSON.stringify(name)}) to check the contract if needed.`,
                    );
                } finally {
                    finish?.();
                }
            };

            const toolsPrelude = codeBindings([
                ...catalog.methods.keys(),
                "codemode.search",
                "codemode.describe",
            ]);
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
                const result = await runSafe({
                    code: `${toolsPrelude}\n${filePrelude}\nexport default (${sanitized});`,
                    timeout: 10000,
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

export const CodeModeTool = createCodeModeTool();
