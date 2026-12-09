import { expect, it } from "vitest";
import {
    conversationCreatedAt,
    conversationDateLabel,
    groupConversations,
} from "./conversation-list";
import en from "./locales/en.json";
import zh from "./locales/zh.json";

it("prefers a saved creation time, then a timestamp ID or the first dated user message", () => {
    const legacyTimestamp = new Date(2025, 3, 2).getTime();
    const firstSentAt = new Date(2025, 3, 3).getTime();
    const history = [
        { role: "user", raw: "undated" },
        { role: "user", raw: "first dated", sentAt: firstSentAt },
        { role: "user", raw: "later", sentAt: firstSentAt + 6000 },
    ] as const;
    const timestampId = { id: `${legacyTimestamp}-0.123` };
    expect(
        conversationCreatedAt({ ...timestampId, createdAt: firstSentAt }, [
            ...history,
        ]),
    ).toBe(firstSentAt);
    expect(conversationCreatedAt(timestampId, [...history])).toBe(
        legacyTimestamp,
    );
    expect(conversationCreatedAt({ id: "uuid" }, [...history])).toBe(
        firstSentAt,
    );
});

it("only uses a legacy branch's own creation time", () => {
    const sentAt = new Date(2024, 1, 10).getTime();
    const history = [{ role: "user" as const, raw: "inherited", sentAt }];
    expect(
        conversationCreatedAt({ id: "branch-uuid", isBranch: true }, history),
    ).toBeUndefined();
    expect(
        conversationCreatedAt(
            { id: `${sentAt + 5000}-0.123`, isBranch: true },
            history,
        ),
    ).toBe(sentAt + 5000);
});

it("sorts newest first within each local day and places unknown dates last", () => {
    const now = new Date(2026, 6, 1, 16).getTime();
    const earlier = new Date(2026, 6, 1, 8).getTime();
    const yesterday = new Date(2026, 5, 30, 23).getTime();
    const entries = [
        { id: "undated" },
        { id: "yesterday", createdAt: yesterday },
        { id: "earlier", createdAt: earlier },
        { id: "newest", createdAt: now },
    ];
    expect(
        Array.from(groupConversations(entries).values(), (group) =>
            group.entries.map(({ id }) => id),
        ),
    ).toEqual([["newest", "earlier"], ["yesterday"], ["undated"]]);
    expect(entries[0].id).toBe("undated");
});

it("labels each calendar day in both languages across month and year boundaries", () => {
    const now = new Date(2026, 0, 3, 0, 10);
    const days = [
        new Date(2026, 0, 3, 23, 50),
        new Date(2026, 0, 2, 23, 50),
        new Date(2026, 0, 1, 23, 50),
        new Date(2025, 11, 31, 23, 50),
        new Date(2025, 11, 30, 23, 50),
        undefined,
    ];
    expect(
        days.map((date) =>
            conversationDateLabel(date, now, "zh", (key) => zh[key]),
        ),
    ).toEqual([
        "今天",
        "昨天",
        "2 天前",
        "3 天前",
        "2025年12月30日",
        "日期未知",
    ]);
    expect(
        days.map((date) =>
            conversationDateLabel(date, now, "en", (key) => en[key]),
        ),
    ).toEqual([
        "Today",
        "Yesterday",
        "2 days ago",
        "3 days ago",
        "Dec 30, 2025",
        "Unknown date",
    ]);
    expect(
        conversationDateLabel(
            new Date(2026, 0, 1),
            new Date(2026, 1, 1),
            "en",
            (key) => en[key],
        ),
    ).toBe("Jan 1");
});
