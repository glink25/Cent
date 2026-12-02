import { expect, it } from "vitest";
import { z } from "zod";
import { openAICompatibleAdapter } from "./openai";

it("sends discriminated tool arguments as an object with their original variants", () => {
    const argSchema = z.discriminatedUnion("action", [
        z.object({ action: z.literal("update"), items: z.array(z.string()) }),
        z.object({ action: z.literal("delete"), ids: z.array(z.string()) }),
    ]);
    const body = openAICompatibleAdapter.buildBody(
        {
            apiKey: "",
            apiType: "open-ai-compatible",
            apiUrl: "https://example.com",
            model: "test",
        },
        [{ role: "user", content: "Update a bill" }],
        [
            {
                name: "modifyBills",
                describe: "Update or delete bills",
                argSchema,
                returnSchema: z.unknown(),
                handler: () => undefined,
            },
        ],
        {},
    );

    expect(body).toMatchObject({
        tools: [
            {
                type: "function",
                function: {
                    name: "modifyBills",
                    parameters: { ...z.toJSONSchema(argSchema), type: "object" },
                },
            },
        ],
    });
});
