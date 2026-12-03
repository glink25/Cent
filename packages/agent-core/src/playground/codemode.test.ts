import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createSession } from "../assistant/session";
import { createTool } from "../assistant/tooling";
import type { ProviderRequest, ProviderRequestChunk } from "../assistant/type";
import { createCatalog } from "./catalog";
import { collectLedgerPages, PlaygroundTool } from "./tool";

const read = createTool({
    name: "metadata",
    describe: "Read the ledger",
    exposure: { native: true, code: true },
    argSchema: z.object({ book: z.string() }),
    returnSchema: z.object({ count: z.number() }),
    handler: () => ({ count: 1 }),
});
const write = {
    ...read,
    name: "modifyBills",
    effect: "write" as const,
};

async function runTurn(toolMode: "code" | "direct", directTools?: string[]) {
    const requests: ProviderRequest[] = [];
    const session = createSession({
        skills: [],
        tools: [PlaygroundTool, read, write],
        toolMode,
        directTools,
        provider: {
            request(input) {
                requests.push(input);
                const stream =
                    (async function* (): AsyncGenerator<ProviderRequestChunk> {
                        yield { answer: "Done.", finishReason: "stop" };
                    })();
                return Object.assign(Promise.resolve(stream), { abort() {} });
            },
        },
    });
    for await (const _ of await session({ message: "Hello" })) {
        // Drain the session to capture all provider requests.
    }
    return requests[0].tools.map(({ name }) => name);
}

describe("Code Mode", () => {
    it("exposes only codemode unless the host selects direct tools", async () => {
        expect(await runTurn("code")).toEqual(["codemode"]);
        expect(await runTurn("code", ["metadata"])).toEqual([
            "codemode",
            "metadata",
        ]);
        expect(await runTurn("direct")).toContain("modifyBills");
    });

    it("keeps discovery and typed capability access scoped to active tools", () => {
        const catalog = createCatalog([read, write], false);
        expect(
            catalog.search("ledger").results.map(({ path }) => path),
        ).toEqual(["ledger.getMetadata"]);
        expect(catalog.describe("ledger.getMetadata").types).toContain(
            '"book": string',
        );
        expect(() => catalog.describe("ledger.modifyBills")).toThrow();
        expect(
            createCatalog([read, write], true).methods.has(
                "ledger.modifyBills",
            ),
        ).toBe(true);
    });

    it("collects every page when the script omits limit", async () => {
        const first = Array.from({ length: 1000 }, (_, i) => i);
        const getPage = async (input: unknown) => {
            const params = input as { cursor?: string };
            return params.cursor
                ? {
                      items: [1000, 1001],
                      hasMore: false,
                      returnedCount: 2,
                      nextCursor: null,
                  }
                : {
                      items: first,
                      hasMore: true,
                      returnedCount: first.length,
                      nextCursor: "next",
                  };
        };
        await expect(
            collectLedgerPages({}, getPage, new AbortController().signal),
        ).resolves.toMatchObject({
            items: [...first, 1000, 1001],
            returnedCount: 1002,
        });
        await expect(
            collectLedgerPages(
                { limit: 1000 },
                getPage,
                new AbortController().signal,
            ),
        ).resolves.toMatchObject({ items: first, nextCursor: "next" });
    });

    it("rejects incomplete and repeated cursors rather than returning partial results", async () => {
        const signal = new AbortController().signal;
        await expect(
            collectLedgerPages(
                {},
                async () => ({ items: [], hasMore: true }),
                signal,
            ),
        ).rejects.toThrow(/cursor/);
        await expect(
            collectLedgerPages(
                {},
                async () => ({ items: [], nextCursor: "repeat" }),
                signal,
            ),
        ).rejects.toThrow(/cursor/);
    });
});
