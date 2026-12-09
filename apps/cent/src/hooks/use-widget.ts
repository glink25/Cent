import { v4 } from "uuid";
import { useShallow } from "zustand/shallow";
import compileWidget from "@/components/widget/core/compile";
import type { Widget } from "@/components/widget/type";
import { reorderLedgerWidgets } from "@/ledger/widget-order";
import { measure } from "@/measurement";
import { useBookStore } from "@/store/book";
import { useLedgerStore } from "@/store/ledger";
import { useUserStore } from "@/store/user";

export function useWidget() {
    const bookId = useBookStore((state) => state.currentBookId);
    const userId = useUserStore((state) => state.id);
    const widgets = useLedgerStore(
        useShallow((state) => state.infos?.meta.widgets ?? []),
    );

    const add = async (
        widget: Omit<Widget, "id" | "createdAt" | "updatedAt">,
    ) => {
        if (!compileWidget(widget.code).apiVersion.startsWith("2."))
            throw new Error("Widget API v2 is required");
        const newWidget: Widget = {
            ...widget,
            id: v4(),
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };

        await useLedgerStore.getState().updateGlobalMeta((prev) => ({
            ...prev,
            widgets: [...(prev.widgets ?? []), newWidget],
        }));
        measure("feature_config_changed", {
            feature: "widget",
            action: "create",
        });

        return newWidget;
    };

    const update = async (
        id: string,
        updates: Partial<Omit<Widget, "id" | "createdAt">>,
    ) => {
        if (
            updates.code !== undefined &&
            !compileWidget(updates.code).apiVersion.startsWith("2.")
        )
            throw new Error("Widget API v2 is required");
        await useLedgerStore.getState().updateGlobalMeta((prev) => ({
            ...prev,
            widgets: (prev.widgets ?? []).map((w) =>
                w.id === id ? { ...w, ...updates, updatedAt: Date.now() } : w,
            ),
        }));
        measure("feature_config_changed", {
            feature: "widget",
            action: "update",
        });
    };

    const remove = async (id: string) => {
        await useLedgerStore.getState().updateGlobalMeta((prev) => ({
            ...prev,
            widgets: (prev.widgets ?? []).filter((w) => w.id !== id),
        }));
        measure("feature_config_changed", {
            feature: "widget",
            action: "delete",
        });
    };

    const reorder = async (orderedIds: string[]) => {
        const assertSameLedger = () => {
            if (
                useBookStore.getState().currentBookId !== bookId ||
                useUserStore.getState().id !== userId
            ) {
                throw new Error("Ledger or account changed");
            }
        };
        assertSameLedger();
        await useLedgerStore.getState().updateGlobalMeta((prev) => {
            assertSameLedger();
            return reorderLedgerWidgets(prev, userId, orderedIds);
        });
    };

    const get = (id: string) => widgets.find((w) => w.id === id);

    const homeWidgets = useLedgerStore(
        useShallow((state) => {
            const meta = state.infos?.meta;
            const homeIds = meta?.personal?.[userId]?.homeWidgets;
            if (!homeIds?.length) return [];

            const installed = new Map(
                (meta?.widgets ?? []).map((widget) => [widget.id, widget]),
            );
            return [...new Set(homeIds)]
                .map((id) => installed.get(id))
                .filter((widget): widget is Widget => widget !== undefined);
        }),
    );

    const toggleHomeWidget = async (widgetId: string) => {
        const wasEnabled = homeWidgets.some((widget) => widget.id === widgetId);
        await useLedgerStore.getState().updatePersonalMeta((prev) => {
            return {
                ...prev,
                homeWidgets: prev.homeWidgets?.includes(widgetId)
                    ? prev.homeWidgets.filter((id) => id !== widgetId)
                    : [...(prev.homeWidgets ?? []), widgetId],
            };
        });
        measure("feature_config_changed", {
            feature: "home_widget",
            action: wasEnabled ? "disable" : "enable",
        });
    };

    return {
        widgets,
        add,
        update,
        remove,
        reorder,
        get,
        homeWidgets,
        toggleHomeWidget,
    };
}
