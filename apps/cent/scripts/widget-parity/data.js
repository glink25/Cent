/**
 * @widget-api 2.0
 * @name Ledger and filter
 * @permissions billing, filter, tag, storage
 */
export default function Main(ctx) {
    const bills = ctx.data.billing;
    return Column(
        Text(bills ? String(bills.length) + ":" + String(bills.find(bill => bill.id === "oldest")?.amount) : "billing hidden"),
        Text(ctx.data.tags ? String(ctx.data.tags.length) : "tags hidden"),
    );
}

export function Filtered(ctx) {
    return Text((ctx.data.filter?.billIds ?? []).join(",") + "/" + (ctx.data.billing?.length ?? 0));
}

export function computed(ctx) {
    return {
        tags: [{ id: ctx.id("derived"), name: "Derived", position: 0 }],
        customFilters: [{ id: ctx.id("filter"), name: "Filtered", filter: {}, modules: [ctx.viewModule("Filtered")] }],
    };
}
