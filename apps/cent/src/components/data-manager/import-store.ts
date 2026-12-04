import { isEqual } from "lodash-es";
import { StorageAPI } from "@/api/storage";
import type { Action } from "@/database/stash";
import type { Bill } from "@/ledger/type";
import { t } from "@/locale";
import { useBookStore } from "@/store/book";
import { useUserStore } from "@/store/user";
import type { ZenPost } from "@/zen/types";
import type {
    ImportSnapshot,
    ImportTarget,
    prepareImport,
} from "./import-data";

export function getImportTarget(): ImportTarget | undefined {
    const bookId = useBookStore.getState().currentBookId;
    const userId = useUserStore.getState().id;
    return bookId && userId != null ? { bookId, userId } : undefined;
}

export function assertImportTarget(target: ImportTarget) {
    const current = getImportTarget();
    if (current?.bookId !== target.bookId || current.userId !== target.userId)
        throw new Error(t("import-target-changed"));
}

export async function readImportSnapshot(
    target: ImportTarget,
    withZen: boolean,
): Promise<ImportSnapshot> {
    assertImportTarget(target);
    const { bookId } = target;
    const [bills, meta, zenPosts] = await Promise.all([
        StorageAPI.getAllItems(bookId),
        StorageAPI.getMeta(bookId),
        withZen ? StorageAPI.getAllZenItems(bookId) : [],
    ]);
    assertImportTarget(target);
    return { bills: bills ?? [], meta: meta ?? {}, zenPosts: zenPosts ?? [] };
}

export async function writeImport(
    target: ImportTarget,
    prepared: Omit<ReturnType<typeof prepareImport>, "personalCount">,
    existing: ImportSnapshot,
    overlap: boolean,
) {
    assertImportTarget(target);
    const { bookId } = target;
    const actions: Action<Bill>[] = prepared.bills.map((value) => ({
        type: "update",
        value,
        timestamp: value.__update_at,
    }));
    if (overlap || !isEqual(prepared.meta, existing.meta))
        actions.push({ type: "meta", metaValue: prepared.meta });
    try {
        if (actions.length) await StorageAPI.batch(bookId, actions, overlap);
    } catch {
        throw new Error(t("import-write-failed"));
    }
    if (prepared.zenPosts === undefined) return;
    const zenActions: Action<ZenPost>[] = prepared.zenPosts.map((value) => ({
        type: "update",
        value,
        timestamp: value.__update_at,
    }));
    if (overlap && !zenActions.length)
        for (const post of existing.zenPosts)
            zenActions.push({ type: "delete", value: post.id });
    if (zenActions.length) {
        try {
            await StorageAPI.batchZen(bookId, zenActions, overlap);
        } catch {
            throw new Error(t("import-zen-write-failed"));
        }
    }
}
