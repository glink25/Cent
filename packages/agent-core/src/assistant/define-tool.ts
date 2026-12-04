import type { z } from "zod";
import type { CreateToolInput, Tool, ZodLikeSchema } from "./type";

export function isZodSchema(schema: unknown): schema is ZodLikeSchema {
    return (
        typeof schema === "object" &&
        schema !== null &&
        "_def" in schema &&
        "safeParse" in schema &&
        typeof (schema as { safeParse?: unknown }).safeParse === "function"
    );
}

export function createTool<
    ArgsSchema extends ZodLikeSchema,
    ReturnSchema extends ZodLikeSchema,
>(
    input: CreateToolInput<ArgsSchema, ReturnSchema>,
): Tool<z.infer<ArgsSchema>, z.infer<ReturnSchema>> {
    const { name, describe, argSchema, returnSchema, handler } = input;
    if (!isZodSchema(returnSchema)) {
        throw new Error("createTool requires zod schemas for returnSchema.");
    }
    return {
        codePath: input.codePath,
        codeWithoutBatch: input.codeWithoutBatch,
        codeBatchWrites: input.codeBatchWrites,
        codeApproval: input.codeApproval,
        exposure: input.exposure ?? { code: false, native: false },
        effect: input.effect ?? "read",
        label: input.label,
        endsTurn: input.endsTurn,
        name,
        describe,
        argSchema,
        returnSchema,
        handler: handler as any,
    };
}
