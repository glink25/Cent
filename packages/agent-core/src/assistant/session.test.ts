import { expect, it, vi } from "vitest";
import { z } from "zod";
import { createSession } from "./session";
import { createTool } from "./tooling";
import type { ProviderRequestChunk } from "./type";

it("completes tool activity in WebViews without Promise.withResolvers", async () => {
    const original = Object.getOwnPropertyDescriptor(Promise, "withResolvers");
    const called = vi.fn();
    const tool = createTool({
        name: "metadata",
        describe: "Read metadata",
        exposure: { native: true, code: true },
        argSchema: z.object({}),
        returnSchema: z.string(),
        handler: async (_, context) => {
            called();
            const done = context.reportToolActivity?.({
                path: "book",
                name: "metadata",
            });
            await Promise.resolve();
            done?.();
            return "ok";
        },
    });
    let calls = 0;
    const session = createSession({
        skills: [],
        tools: [tool],
        provider: {
            request() {
                const stream =
                    (async function* (): AsyncGenerator<ProviderRequestChunk> {
                        if (calls++ === 0) {
                            yield {
                                answer: "",
                                toolCalls: [
                                    { id: "one", name: "metadata", params: {} },
                                ],
                                finishReason: "tool_calls",
                            };
                        } else {
                            yield { answer: "Done", finishReason: "stop" };
                        }
                    })();
                return Object.assign(Promise.resolve(stream), { abort() {} });
            },
        },
    });
    let status: string | undefined;
    try {
        Reflect.deleteProperty(Promise, "withResolvers");
        for await (const update of await session({ message: "Read" })) {
            status = update.status;
        }
    } finally {
        if (original) Object.defineProperty(Promise, "withResolvers", original);
    }
    expect(called).toHaveBeenCalledOnce();
    expect(calls).toBe(2);
    expect(status).toBe("completed");
});
