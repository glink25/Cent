import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createSession } from "../assistant/session";
import { createTool } from "../assistant/tooling";
import type { ProviderRequest, ProviderRequestChunk } from "../assistant/type";
import { ledgerToolContracts } from "../ledger-tools";
import { createCatalog } from "./catalog";
import { CodeModeTool, collectLedgerPages } from "./tool";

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

async function requestFor(
    toolMode: "code" | "direct",
    directTools?: string[],
    batch = false,
) {
    const requests: ProviderRequest[] = [];
    const session = createSession({
        skills: [],
        tools: [{ ...CodeModeTool, codeBatchWrites: batch }, read, write],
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
    return requests[0];
}

async function runTurn(toolMode: "code" | "direct", directTools?: string[]) {
    return (await requestFor(toolMode, directTools)).tools.map(
        ({ name }) => name,
    );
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

    it("advertises the actual first-request Code Mode namespace index", async () => {
        const request = await requestFor("code");
        const first = request.tools[0].describe;
        expect(first).toContain("isolated Worker");
        expect(first).toContain('codemode.search("task")');
        expect(request.history.find(({ role }) => role === "system")?.raw).toBe(
            (await requestFor("direct")).history.find(
                ({ role }) => role === "system",
            )?.raw,
        );
        expect(first).toContain("ledger: getMetadata");
        expect(first).toContain(
            'ledger.getMetadata(input: { "book": string })',
        );
        expect(first).not.toContain("modifyBills");
        expect(first).not.toContain("fs.write");
        expect(
            (await requestFor("code", [], true)).tools[0].describe,
        ).toContain("modifyBills");
    });

    it("finds bilingual aliases and ranks typo suggestions in the same namespace", () => {
        const query = { ...read, ...ledgerToolContracts.query };
        const aggregate = { ...read, ...ledgerToolContracts.aggregate };
        const catalog = createCatalog([read, query, aggregate], false, true);
        expect(catalog.search("请保存文件").results[0]?.path).toBe("fs.write");
        expect(catalog.search("读取账单").results[0]?.path).toBe(
            "ledger.queryBills",
        );
        expect(catalog.search("spending totals").results[0]?.path).toBe(
            "ledger.aggregateBills",
        );
        expect(catalog.search("ledger.querBills").suggestions?.[0]).toBe(
            "ledger.queryBills",
        );
        expect(() => catalog.describe("ledger.querBills")).toThrow(
            /Available candidates: ledger.queryBills/,
        );
        expect(catalog.describe("  LEDGER.queryBills ").types).toContain(
            "Omitting limit",
        );
        expect(catalog.describe("ledger.queryBills").types).not.toContain(
            "Default: 100.",
        );
    });

    it("describes defaults, formats, local refs, and authorization", () => {
        const fetch = {
            ...read,
            name: "fetch",
            effect: "write" as const,
            codeApproval: "authorization" as const,
            codeWithoutBatch: true,
            inputJsonSchema: {
                type: "object",
                required: ["url"],
                properties: {
                    url: {
                        type: "string",
                        format: "uri",
                        description: "Public HTTPS URL.",
                    },
                    method: { $ref: "#/$defs/Method", default: "GET" },
                },
                $defs: { Method: { enum: ["GET", "POST"] } },
            },
        };
        expect(
            createCatalog([fetch], false, false, false).introduction(),
        ).not.toContain("network:");
        const catalog = createCatalog([fetch], false, false, true);
        const { types } = catalog.describe("network.fetch");
        expect(types).toContain("Public HTTPS URL. Format: uri.");
        expect(types).toContain('Default: "GET".');
        expect(types).toContain('"method"?: "GET" | "POST"');
        expect(types).toContain("May pause for host authorization");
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

    it("discovers the conversation file API only when that store is available", () => {
        const catalog = createCatalog([read], false, true);
        expect(catalog.search("fs").results.map(({ path }) => path)).toContain(
            "fs.write",
        );
        expect(catalog.describe("fs").types).toContain("fs.read(path: string");
        expect(catalog.describe("fs.write").types).toContain("Uint8Array");
        expect(catalog.methods.has("fs.write")).toBe(false);
        expect(() => createCatalog([read], false).describe("fs")).toThrow();
        expect(catalog.search("metadata").results[0]?.path).toBe(
            "ledger.getMetadata",
        );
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
