type Identity = string | number;
type RecordAuthor = {
    id: string;
    time: number;
    creatorId?: Identity;
    userId?: Identity;
};
type Members = {
    _webDAVUserAliases?: string[];
    personal?: Record<string, unknown>;
};

export function folderMembers(
    meta: Members,
    bills: RecordAuthor[],
    zen: RecordAuthor[],
) {
    const identities = new Map<string, Identity>();
    const add = (id: unknown) => {
        if (
            !(
                (typeof id === "string" && id.trim()) ||
                (typeof id === "number" && Number.isSafeInteger(id))
            )
        )
            return;
        const key = String(id);
        if (!identities.has(key) || typeof id === "number")
            identities.set(key, id as Identity);
    };
    const ordered = (rows: RecordAuthor[]) =>
        [...rows].sort(
            (a, b) =>
                a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        );
    if (Array.isArray(meta._webDAVUserAliases))
        meta._webDAVUserAliases.forEach(add);
    Object.keys(meta.personal ?? {})
        .sort()
        .forEach(add);
    ordered(bills).forEach((item) => add(item.creatorId));
    ordered(zen).forEach((item) => add(item.userId));
    if (!identities.size) add("me");
    return [...identities.values()];
}

export const folderIdentityKey = (folder: string, book: string) =>
    `cent-folder-viewer:${JSON.stringify([folder, book])}`;
