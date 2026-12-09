import type { Full } from "@/database/stash";
import type { Bill } from "@/ledger/type";

export type DataFilter = {
    start?: number;
    end?: number;
    type?: "income" | "expense";
    creatorIds?: string[];
    categoryIds?: string[];
    tagIds?: string[];
    excludeTagIds?: string[];
    keyword?: string;
    minAmount?: number;
    maxAmount?: number;
};
export function creatorKey(
    id: Bill["creatorId"] | null | undefined,
): string | null {
    if (typeof id === "string") return id || null;
    return typeof id === "number" && Number.isFinite(id) ? String(id) : null;
}

export function selectBills(bills: Bill[], filter: DataFilter): Bill[] {
    return bills
        .filter(
            (bill) =>
                (filter.start === undefined || bill.time >= filter.start) &&
                (filter.end === undefined || bill.time < filter.end) &&
                (filter.creatorIds === undefined ||
                    filter.creatorIds.includes(
                        creatorKey(bill.creatorId) ?? "",
                    )) &&
                (!filter.type || bill.type === filter.type) &&
                (filter.categoryIds === undefined ||
                    filter.categoryIds.includes(bill.categoryId)) &&
                (filter.tagIds === undefined ||
                    filter.tagIds.some((id) => bill.tagIds?.includes(id))) &&
                !filter.excludeTagIds?.some((id) =>
                    bill.tagIds?.includes(id),
                ) &&
                (!filter.keyword ||
                    bill.comment
                        ?.toLocaleLowerCase()
                        .includes(filter.keyword.toLocaleLowerCase())) &&
                (filter.minAmount === undefined ||
                    bill.amount >= filter.minAmount) &&
                (filter.maxAmount === undefined ||
                    bill.amount <= filter.maxAmount),
        )
        .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
}
export function summarizeBills(bills: Bill[]) {
    let income = 0;
    let expense = 0;
    for (const bill of bills) {
        if (!Number.isSafeInteger(bill.amount))
            throw new Error("Invalid integer bill amount");
        if (bill.type === "income") income += bill.amount;
        else expense += bill.amount;
    }
    if (!Number.isSafeInteger(income) || !Number.isSafeInteger(expense))
        throw new Error("Amount exceeds safe integer range");
    return { count: bills.length, income, expense, net: income - expense };
}
export function aggregateBills(
    bills: Bill[],
    groupBy: "month" | "category" | "type" | "creator",
    timeZone: string,
) {
    const formatter =
        groupBy === "month"
            ? new Intl.DateTimeFormat("en", {
                  timeZone,
                  year: "numeric",
                  month: "2-digit",
              })
            : undefined;
    const groups = new Map<string | null, Bill[]>();
    for (const bill of bills) {
        const parts = formatter?.formatToParts(bill.time);
        const key = parts
            ? `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}`
            : groupBy === "category"
              ? bill.categoryId
              : groupBy === "creator"
                ? creatorKey(bill.creatorId)
                : bill.type;
        const rows = groups.get(key) ?? [];
        rows.push(bill);
        groups.set(key, rows);
    }
    return [...groups]
        .sort(([a], [b]) => (a ?? "").localeCompare(b ?? ""))
        .map(([key, rows]) => ({ key, ...summarizeBills(rows) }));
}

export function readableBills(items: Bill[]) {
    return items.filter(
        (bill) =>
            typeof bill.id === "string" &&
            Number.isFinite(bill.time) &&
            Number.isSafeInteger(bill.amount) &&
            (bill.type === "income" || bill.type === "expense"),
    );
}

export function stripBillStorageFields({
    __create_at,
    __update_at,
    __delete_at,
    ...bill
}: Bill & Partial<Full<Bill>>): Bill {
    return bill;
}
