import type { History } from "../../assistant";

type DatedConversation = {
    id: string;
    isBranch?: true;
    createdAt?: number;
};

export function validCreationTime(value: unknown): value is number {
    return typeof value === "number" && value > 0 && value <= 8.64e15;
}

export function conversationCreatedAt(
    conversation: DatedConversation,
    history: History = [],
): number | undefined {
    if (validCreationTime(conversation.createdAt))
        return conversation.createdAt;
    const legacyTime = Number(/^(\d{13})-/.exec(conversation.id)?.[1]);
    if (validCreationTime(legacyTime)) return legacyTime;
    if (conversation.isBranch) return;

    for (const message of history) {
        if (message.role === "user" && validCreationTime(message.sentAt))
            return message.sentAt;
    }
}

function calendarDay(date: Date) {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function groupConversations<T extends DatedConversation>(
    entries: readonly T[],
) {
    const groups = new Map<number | undefined, { date?: Date; entries: T[] }>();
    const sorted = [...entries].sort(
        (a, b) =>
            (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.id.localeCompare(b.id),
    );
    for (const entry of sorted) {
        const date =
            entry.createdAt === undefined
                ? undefined
                : new Date(entry.createdAt);
        const day = date && calendarDay(date);
        const group = groups.get(day);
        if (group) group.entries.push(entry);
        else groups.set(day, { date, entries: [entry] });
    }
    return groups;
}

export function conversationDateLabel(
    date: Date | undefined,
    now: Date,
    locale: string,
    t: (
        key:
            | "chatDateToday"
            | "chatDateYesterday"
            | "chatDateDaysAgo"
            | "chatDateUnknown",
    ) => string,
) {
    if (!date) return t("chatDateUnknown");
    const daysAgo = (calendarDay(now) - calendarDay(date)) / 86_400_000;
    if (daysAgo === 0) return t("chatDateToday");
    if (daysAgo === 1) return t("chatDateYesterday");
    if (daysAgo >= 2 && daysAgo <= 3)
        return t("chatDateDaysAgo").replace("{{days}}", String(daysAgo));

    return new Intl.DateTimeFormat(locale, {
        month: "short",
        day: "numeric",
        year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    }).format(date);
}
