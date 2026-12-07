import { sourceDigest } from "@glink25/agent-core/assistant/context";
import { expect, it, vi } from "vitest";
import type { History, Message } from "../../assistant";
import { branchConversation } from "./conversation";
import { type Chat, createConversations } from "./state";

it("only lists a new chat after an update and keeps its original creation time", async () => {
    const conversations = createConversations("test", (error) => {
        throw error;
    });
    conversations.index.setState({ ready: true, loading: false });
    vi.useFakeTimers();
    try {
        const createdAt = new Date(2026, 11, 7).getTime();
        vi.setSystemTime(createdAt);

        const first = conversations.add({
            id: "first",
            scope: "test",
            history: [],
        });
        await conversations.select("first");
        expect(conversations.index.getState().entries).toEqual([]);

        vi.setSystemTime(createdAt + 60_000);
        conversations.add({ id: "second", scope: "test", history: [] });
        await conversations.select("second");
        expect(conversations.index.getState().entries).toEqual([]);

        await conversations.select("first");
        first.update((chat) => ({
            ...chat,
            draft: { text: "Draft", assets: [] },
        }));
        first.update((chat) => ({ ...chat, status: "completed" }));
        expect(conversations.index.getState()).toMatchObject({
            active: "first",
            entries: [{ id: "first", createdAt, status: "completed" }],
        });
    } finally {
        vi.useRealTimers();
    }
});

it("forks the exact history prefix and keeps only matching context", () => {
    const earlier = { role: "user", raw: "earlier", id: "earlier" } as const;
    const reply: Message = {
        role: "assistant",
        raw: "answer",
        formatted: { answer: "answer" },
    };
    const history: History = [
        earlier,
        { role: "assistant", raw: "called", formatted: { tools: [] } },
        {
            role: "tool",
            raw: "result",
            formatted: { name: "query", params: {}, returns: "result" },
        },
        reply,
        { role: "user", id: "later", raw: "later" },
    ];
    const state = {
        version: 1 as const,
        summary: "summary",
        compactions: 1,
        coveredThroughId: "earlier",
        sourceDigest: sourceDigest([earlier]),
    };
    const event = {
        id: "kept",
        anchorId: "earlier",
        coveredThroughId: "earlier",
    };
    const source: Chat = {
        id: "original",
        scope: "book",
        history,
        contextState: state,
        contextEvents: [event, { id: "future", anchorId: "later" }],
        contextStatus: "compacting",
    };
    expect(branchConversation(source, reply, "branch")).toEqual({
        id: "branch",
        scope: "book",
        isBranch: true,
        history: history.slice(0, 4),
        contextState: state,
        contextEvents: [event],
    });
    expect(source.history).toHaveLength(5);
    expect(
        branchConversation({ ...source, pending: true }, reply, "b"),
    ).toMatchObject({ history: history.slice(0, 4) });
    const laterState = { ...state, coveredThroughId: "later" };
    expect(
        branchConversation({ ...source, contextState: laterState }, reply, "b")
            ?.contextState,
    ).toBeUndefined();
});

it("forks the visible streaming reply without transferring the running turn", () => {
    const user = { role: "user", id: "user", raw: "Question" } as const;
    const visible = {
        role: "assistant",
        id: "reply",
        raw: "Partial answer",
        formatted: { answer: "Partial answer" },
    } as const;
    const latest = {
        ...visible,
        raw: "Longer answer",
        formatted: { answer: "Longer answer" },
    };
    const files = { "notes.txt": "current" };
    const source: Chat = {
        id: "original",
        scope: "book",
        pending: true,
        history: [user, latest],
        files,
    };
    expect(branchConversation(source, visible, "branch")).toEqual({
        id: "branch",
        scope: "book",
        isBranch: true,
        history: [user, visible],
        files,
        fileCheckpoints: { reply: files },
    });
    expect(source.history.at(-1)).toBe(latest);
});

it("inherits files as of the chosen reply, including further branches", () => {
    const a = {
        id: "a",
        role: "assistant",
        raw: "first",
        formatted: { answer: "first" },
    } as const;
    const b = { ...a, id: "b" };
    const source: Chat = {
        id: "chat",
        scope: "workspace",
        history: [a, b],
        files: { "index.html": "current" },
        fileCheckpoints: {
            a: { "index.html": "first" },
            b: { "index.html": "second" },
        },
    };
    const branch = branchConversation(source, a, "branch");
    expect(branch?.files).toEqual({ "index.html": "first" });
    expect(branch?.fileCheckpoints).toEqual({
        a: { "index.html": "first" },
    });
    expect(source.files).toEqual({ "index.html": "current" });
    expect(branch && branchConversation(branch, a, "nested")?.files).toEqual(
        branch?.files,
    );
});
