import type { GlobalMeta } from "./type";

function reorderKnownItems<T>(
    items: T[],
    orderedIds: string[],
    getId: (item: T) => string,
): T[] {
    const ranks = new Map(orderedIds.map((id, index) => [id, index]));
    const sorted = items
        .flatMap((item) => {
            const rank = ranks.get(getId(item));
            return rank === undefined ? [] : [{ item, rank }];
        })
        .sort((a, b) => a.rank - b.rank);
    let index = 0;
    // Items absent from the submitted order keep their slots.
    return items.map((item) =>
        ranks.has(getId(item)) ? (sorted[index++]?.item ?? item) : item,
    );
}

export function reorderLedgerWidgets(
    meta: GlobalMeta,
    userId: string | number,
    orderedIds: string[],
): GlobalMeta {
    if (!meta.widgets) return meta;
    const widgets = reorderKnownItems(meta.widgets, orderedIds, (w) => w.id);
    const personal = meta.personal?.[userId];
    if (!personal?.homeWidgets) return { ...meta, widgets };

    const homeWidgets = reorderKnownItems(
        personal.homeWidgets,
        widgets.map((widget) => widget.id),
        (id) => id,
    );
    return {
        ...meta,
        widgets,
        personal: {
            ...meta.personal,
            [userId]: { ...personal, homeWidgets },
        },
    };
}
