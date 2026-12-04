import type { Action } from "@/database/stash";
import type { Bill, GlobalMeta } from "@/ledger/type";

export type Snapshot = {
    bills: Bill[];
    meta: GlobalMeta;
    viewer: string | number;
};
type BillPatch = { id: string; before?: Bill; after?: Bill };
type MetaPatch = {
    key: keyof GlobalMeta;
    user?: string | number;
    field?: string;
    recordId?: string;
    before?: unknown;
    after?: unknown;
};
export type Patch = BillPatch | MetaPatch;
export type Prepared = { patches: Patch[]; alwaysAsk?: boolean };
export type Prepare = (snapshot: Snapshot) => Prepared | Promise<Prepared>;

export function target(patch: Patch) {
    return "id" in patch ? `bill:${patch.id}` : (patch.field ?? patch.key);
}

export function valueAt(data: Snapshot, patch: Patch) {
    if ("id" in patch) return data.bills.find((bill) => bill.id === patch.id);
    if (patch.user !== undefined && patch.field) {
        return data.meta.personal?.[patch.user]?.[
            patch.field as keyof NonNullable<GlobalMeta["personal"]>[string]
        ];
    }
    return data.meta[patch.key];
}

export function patchActions(
    original: GlobalMeta,
    patches: Patch[],
    next: "before" | "after" = "after",
): Action<Bill>[] {
    const meta = { ...original };
    const actions: Action<Bill>[] = [];
    for (const patch of patches) {
        if ("id" in patch) {
            const value = patch[next];
            actions.push(
                value
                    ? { type: "update", value }
                    : { type: "delete", value: patch.id },
            );
        } else if (patch.user !== undefined && patch.field) {
            const personal = {
                ...meta.personal?.[patch.user],
                [patch.field]: patch[next],
            };
            meta.personal = { ...meta.personal, [patch.user]: personal };
        } else {
            Object.assign(meta, { [patch.key]: patch[next] });
        }
    }
    if (patches.some((patch) => "key" in patch))
        actions.push({ type: "meta", metaValue: meta });
    return actions;
}

export function projectSnapshot(data: Snapshot, patches: Patch[]): Snapshot {
    const bills = new Map(data.bills.map((bill) => [bill.id, bill]));
    let meta = data.meta;
    for (const action of patchActions(data.meta, patches)) {
        if (action.type === "meta") meta = action.metaValue;
        if (action.type === "update" && typeof action.value === "object")
            bills.set(action.value.id, action.value);
        if (action.type === "delete" && typeof action.value === "string")
            bills.delete(action.value);
    }
    return { ...data, bills: [...bills.values()], meta };
}
