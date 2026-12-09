import { z } from "zod";
import { createTool, type Tool } from "@/assistant";
import { getChangeStatus, proposeChange } from "./changes";
import { createMutationTools } from "./mutation-rules";
import { widgetOperations } from "./widget-operations";

const validateWidget = widgetOperations.find(
    (tool) => tool.name === "validateWidget",
)!;

export const mutationTools = [
    ...createMutationTools({
        proposeChange,
        validateWidget: async (input, ctx) =>
            (await validateWidget.handler(input, ctx)) as {
                valid: boolean;
                error?: string;
            },
    }),
    createTool({
        name: "getChangeStatus",
        label: "查询变更状态",
        exposure: { native: true, code: true },
        describe:
            "Read the result of a WebMCP change by ID. A pending result requires the user to approve in Cent.",
        argSchema: z.object({ changeId: z.string().min(1) }),
        returnSchema: z.unknown(),
        handler: ({ changeId }) => getChangeStatus(changeId),
    }),
] as Tool[];
