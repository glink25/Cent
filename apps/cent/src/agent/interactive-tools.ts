import { CreateWidgetTool } from "@/components/assistant/tools/widget-tool";
import { readImportData } from "@/components/data-manager/import-data";
import { getImportTarget } from "@/components/data-manager/import-store";
import { previewImport } from "@/components/data-manager/preview-form";
import { mutationTools } from "./mutation-tools";

const importContract = mutationTools.find(
    (tool) => tool.name === "importBills",
)!;

export const interactiveImportTool = {
    ...importContract,
    codeWithoutBatch: true,
    codeApproval: "foreground" as const,
    describe:
        "Import bills through Cent's dedicated import preview. Prefer this for adding or importing bills. Read ledger.getMetadata for category/tag IDs first. Amounts are integers scaled by 10000; time is epoch milliseconds. The user reviews and saves or cancels in the preview. Report only the returned outcome; never retry cancellation through a different write tool.",
    handler: async (
        input: unknown,
        ctx: Parameters<typeof importContract.handler>[1],
    ) => {
        ctx.signal?.throwIfAborted();
        const target = getImportTarget();
        if (!target) throw new Error("No active ledger");
        const { items, meta } = input as {
            items: Record<string, unknown>[];
            meta?: unknown;
        };
        const data = readImportData({
            items: items.map((item) => ({ ...item, id: crypto.randomUUID() })),
            meta,
        });
        const saved = await previewImport(data, target, undefined, ctx.signal);
        return { saved, cancelled: !saved };
    },
};

export const interactiveWidgetTool = {
    ...CreateWidgetTool,
    exposure: { code: true, native: true },
    codeWithoutBatch: true,
    codeApproval: "foreground" as const,
};
