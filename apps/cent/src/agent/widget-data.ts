import { z } from "zod";
import type { GlobalMeta } from "@/ledger/type";

export const listWidgetsInput = z.object({ id: z.string().optional() });

export function listWidgets(meta: GlobalMeta, id?: string) {
    const widgets = (meta.widgets ?? []).map(
        ({ storage: _, ...widget }) => widget,
    );
    if (!id) return widgets;
    const widget = widgets.find((w) => w.id === id);
    if (!widget) throw new Error("Widget not found");
    return widget;
}
