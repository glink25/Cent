import { getZenPostDayId } from "@glink25/zen";
import dayjs from "dayjs";
import { isEqual, merge } from "lodash-es";
import type { Full } from "@/database/stash";
import { BillCategories } from "@/ledger/category";
import type {
    Bill,
    ExportedJSON,
    GlobalMeta,
    PersonalMeta,
} from "@/ledger/type";
import { appendCategories } from "@/ledger/utils";
import type { ZenPost } from "@/zen/types";

export type ImportData = Omit<ExportedJSON, "meta"> & {
    meta?: Partial<GlobalMeta>;
};

export type ImportTarget = { bookId: string; userId: Bill["creatorId"] };
export type ImportOptions = {
    selected: ReadonlySet<string>;
    asMine: boolean;
    strategy: "append" | "overlap";
    deduplicateBy?: "id";
};
export type ImportSnapshot = {
    bills: Full<Bill>[];
    zenPosts: Full<ZenPost>[];
    meta: Partial<GlobalMeta>;
};

export function readImportData(value: unknown): ImportData {
    if (
        !value ||
        typeof value !== "object" ||
        !("items" in value) ||
        !Array.isArray(value.items) ||
        value.items.some(
            (item) =>
                !item ||
                typeof item.id !== "string" ||
                !item.id ||
                !Number.isFinite(item.time) ||
                !Number.isFinite(item.amount),
        ) ||
        ("zenPosts" in value &&
            value.zenPosts !== undefined &&
            (!Array.isArray(value.zenPosts) ||
                value.zenPosts.some(
                    (item) =>
                        !item ||
                        typeof item.id !== "string" ||
                        item.userId == null ||
                        !Number.isFinite(item.time),
                ))) ||
        ("users" in value &&
            value.users !== undefined &&
            (!Array.isArray(value.users) ||
                value.users.some(
                    (user) =>
                        !user ||
                        (typeof user.id !== "string" &&
                            typeof user.id !== "number") ||
                        typeof user.name !== "string",
                ))) ||
        ("meta" in value &&
            value.meta !== undefined &&
            (!value.meta ||
                typeof value.meta !== "object" ||
                Array.isArray(value.meta)))
    )
        throw new Error("Invalid Cent import data");
    return value as ImportData;
}

export function getImportUsers(data: ImportData, target: ImportTarget) {
    const users = new Map<string, { id: string; bills: number }>();
    const add = (id: string) => {
        const user = users.get(id) ?? { id, bills: 0 };
        users.set(id, user);
        return user;
    };
    for (const bill of data.items)
        add(String(bill.creatorId ?? target.userId)).bills++;
    for (const post of data.zenPosts ?? []) add(String(post.userId));
    for (const id of Object.keys(data.meta?.personal ?? {})) add(id);
    return [...users.values()];
}

function mergeLists<T>(
    primary: T[] | undefined,
    secondary: T[] | undefined,
    key: (item: T) => string,
) {
    if (!primary && !secondary) return undefined;
    const entries = new Map<string, T>();
    for (const item of [...(primary ?? []), ...(secondary ?? [])]) {
        const id = key(item);
        if (!entries.has(id)) entries.set(id, item);
    }
    return [...entries.values()];
}

// The first configuration owns conflicts, including deliberate false and null values.
function fillMissing<T extends object>(primary?: T, secondary?: T): T {
    return Object.fromEntries([
        ...Object.entries(secondary ?? {}),
        ...Object.entries(primary ?? {}).filter(
            ([, value]) => value !== undefined,
        ),
    ]) as T;
}

function mergePersonal(
    primary: PersonalMeta,
    secondary: PersonalMeta,
): PersonalMeta {
    const combined = fillMissing(primary, secondary);
    if (primary.names || secondary.names)
        combined.names = { ...secondary.names, ...primary.names };
    if (primary.rates || secondary.rates)
        combined.rates = { ...secondary.rates, ...primary.rates };
    if (primary.zen || secondary.zen)
        combined.zen = fillMissing(primary.zen, secondary.zen);
    if (primary.assistant || secondary.assistant) {
        const first = primary.assistant;
        const next = secondary.assistant;
        combined.assistant = fillMissing(first, next);
        if (first?.bigmodel || next?.bigmodel)
            combined.assistant.bigmodel = fillMissing(
                first?.bigmodel,
                next?.bigmodel,
            );
        if (first?.configs || next?.configs)
            combined.assistant.configs = mergeLists(
                first?.configs,
                next?.configs,
                (item) => item.id,
            );
    }
    if (primary.tagGroups || secondary.tagGroups)
        combined.tagGroups = mergeLists(
            primary.tagGroups,
            secondary.tagGroups,
            (item) => item.id,
        );
    if (primary.scheduleds || secondary.scheduleds)
        combined.scheduleds = mergeLists(
            primary.scheduleds,
            secondary.scheduleds,
            (item) => item.id,
        );
    if (primary.homeWidgets || secondary.homeWidgets)
        combined.homeWidgets = mergeLists(
            primary.homeWidgets,
            secondary.homeWidgets,
            (id) => id,
        );
    if (primary.zenPosts || secondary.zenPosts)
        combined.zenPosts = mergeLists(
            primary.zenPosts,
            secondary.zenPosts,
            (item) => item.id,
        );
    return combined;
}

function normalizeZen<T extends ZenPost>(
    post: T,
    target: ImportTarget,
    asMine: boolean,
): T {
    const day = getZenPostDayId(post);
    return {
        ...post,
        id: asMine ? `zen-${day}-${target.userId}` : post.id,
        time: dayjs(day).startOf("day").valueOf(),
        userId: asMine ? String(target.userId) : post.userId,
        bookId: target.bookId,
    };
}

function mergePersonalSources(current: PersonalMeta, sources: PersonalMeta[]) {
    const result = sources.reduce(mergePersonal, { ...current });
    const configs = new Set(result.assistant?.configs?.map((item) => item.id));
    const defaultConfigId = sources
        .map((source) => source.assistant?.defaultConfigId)
        .find((id) => id !== undefined && configs.has(id));
    const zenConfigId = sources
        .map((source) => source.zen?.aiConfigId)
        .find((id) => id === null || (id !== undefined && configs.has(id)));
    if (result.assistant && current.assistant?.defaultConfigId === undefined) {
        result.assistant = { ...result.assistant };
        if (defaultConfigId === undefined)
            delete result.assistant.defaultConfigId;
        else result.assistant.defaultConfigId = defaultConfigId;
    }
    if (result.zen && current.zen?.aiConfigId === undefined) {
        result.zen = { ...result.zen };
        if (zenConfigId === undefined) delete result.zen.aiConfigId;
        else result.zen.aiConfigId = zenConfigId;
    }
    return result;
}

function planMetadata(
    current: Partial<GlobalMeta>,
    incoming: Partial<GlobalMeta> | undefined,
    options: ImportOptions,
    target: ImportTarget,
) {
    const { personal: previousPersonal, ...previousShared } = current;
    const { personal: sourcePersonal, ...sourceShared } = incoming ?? {};
    const overlap = options.strategy === "overlap";
    const meta: Partial<GlobalMeta> = overlap
        ? { ...sourceShared }
        : merge({}, previousShared, sourceShared);
    if (!overlap && sourceShared.categories) {
        const categories = appendCategories(
            previousShared.categories?.length
                ? previousShared.categories
                : BillCategories,
            [...sourceShared.categories],
        );
        meta.categories = isEqual(categories, BillCategories)
            ? undefined
            : categories;
    }

    const sources = Object.entries(sourcePersonal ?? {})
        .filter(([id]) => options.selected.has(id))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const personal = new Map(
        overlap ? [] : Object.entries(previousPersonal ?? {}),
    );
    if (options.asMine) {
        const mine = String(target.userId);
        const currentMine =
            previousPersonal && Object.hasOwn(previousPersonal, mine)
                ? previousPersonal[mine]
                : undefined;
        if (currentMine || sources.length) {
            const reassigned = sources.map(([, source]) =>
                source.zenPosts
                    ? {
                          ...source,
                          zenPosts: source.zenPosts.map((post) =>
                              normalizeZen(post, target, true),
                          ),
                      }
                    : source,
            );
            const combined = mergePersonalSources(
                currentMine ?? {},
                reassigned,
            );
            if (reassigned.some((source) => source.zenPosts?.length))
                combined.zenPosts = mergeLists(
                    currentMine?.zenPosts,
                    newestZen(
                        reassigned.flatMap((source) => source.zenPosts ?? []),
                    ),
                    (post) => post.id,
                );
            personal.set(mine, combined);
        }
    } else {
        for (const [id, source] of sources)
            personal.set(
                id,
                mergePersonalSources(personal.get(id) ?? {}, [source]),
            );
    }
    if (personal.size || (!overlap && previousPersonal))
        meta.personal = Object.fromEntries(personal);
    return { meta, personalCount: sources.length };
}

export function prepareImport(
    data: ImportData,
    target: ImportTarget,
    options: ImportOptions,
    existing: ImportSnapshot,
) {
    const append = options.strategy === "append";
    const ids = new Set(append ? existing.bills.map((bill) => bill.id) : []);
    const existingTimes = new Map<string, Set<number>>();
    if (append && options.deduplicateBy !== "id")
        for (const bill of existing.bills) {
            const id = String(bill.creatorId);
            const times = existingTimes.get(id) ?? new Set<number>();
            times.add(bill.time);
            existingTimes.set(id, times);
        }
    const bills: Full<Bill>[] = [];
    for (const bill of data.items) {
        const source = bill.creatorId ?? target.userId;
        if (!options.selected.has(String(source))) continue;
        const creatorId = options.asMine ? target.userId : source;
        if (
            ids.has(bill.id) ||
            existingTimes.get(String(creatorId))?.has(bill.time)
        )
            continue;
        bills.push({ ...bill, creatorId });
        ids.add(bill.id);
    }

    const existingZen = new Set(
        append ? existing.zenPosts.map((post) => post.id) : [],
    );
    const posts = data.zenPosts
        ?.filter((post) => options.selected.has(String(post.userId)))
        .map((post) => normalizeZen(post, target, options.asMine))
        .filter((post) => !existingZen.has(post.id));
    return {
        bills,
        zenPosts: posts && newestZen(posts),
        ...planMetadata(existing.meta, data.meta, options, target),
    };
}

function newestZen<T extends ZenPost>(posts: T[]) {
    const byId = new Map<string, T>();
    for (const post of posts) {
        const previous = byId.get(post.id);
        if (!previous || post.completedAt > previous.completedAt)
            byId.set(post.id, post);
    }
    return [...byId.values()];
}
