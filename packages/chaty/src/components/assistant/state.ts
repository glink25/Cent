import type { PlaygroundFiles } from "@glink25/agent-core/playground/files";
import { createStore } from "zustand/vanilla";
import type {
    ContextEvent,
    ContextMetrics,
    ContextState,
    ConversationReference,
    History,
    TurnResult,
} from "../../assistant";
import { conversationTitle } from "./conversation";
import { conversationCreatedAt, validCreationTime } from "./conversation-list";
import type { PendingApproval } from "./turns";
import type { ViewPosition } from "./view-position";

export type Input = {
    text: string;
    assets: File[];
    references?: ConversationReference[];
};

export const EMPTY_INPUT: Input = { text: "", assets: [] };
export type ChatStatus =
    | "idle"
    | "running"
    | "attention"
    | "completed"
    | "failed";

export type Chat = {
    id: string;
    scope: string | null;
    isBranch?: true;
    files?: PlaygroundFiles;
    fileCheckpoints?: Readonly<Record<string, PlaygroundFiles>>;
    history: History;
    contextState?: ContextState;
    contextEvents?: ContextEvent[];
    pendingContextEvent?: ContextEvent;
    contextStatus?: TurnResult["contextStatus"];
    contextMetrics?: ContextMetrics;
    pending?: boolean;
    awaitingResponse?: boolean;
    activeTool?: string;
    activity?: TurnResult["activity"];
    turnStartedAt?: number;
    abortController?: { abort(): void };
};

export type Conversation = Chat & {
    draft: Input;
    status: ChatStatus;
    approval?: PendingApproval;
    foreground?: boolean;
    latestTurnId?: string;
};

type Entry = Pick<Conversation, "id" | "isBranch" | "status"> & {
    title: string;
    createdAt?: number;
    unread?: Outcome;
};
type Outcome = Extract<ChatStatus, "completed" | "failed">;
type RecordMeta = {
    createdAt?: number;
    viewPosition?: ViewPosition;
    unread?: Outcome;
    [key: string]: unknown;
};
type RecordValue = {
    revision: number;
    chat: Conversation;
    meta?: RecordMeta;
};
type LegacySnapshot = {
    version: number;
    state: { chats: Chat[] };
};

const isWorking = (status: ChatStatus) =>
    status === "running" || status === "attention";

export function chatIndicator(entry: Pick<Entry, "status" | "unread">) {
    return isWorking(entry.status) ? entry.status : (entry.unread ?? "idle");
}
type IndexState = {
    entries: Entry[];
    active: string;
    loading: boolean;
    ready: boolean;
};

let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("chaty-v1", 1);
        let blocked = false;
        request.onupgradeneeded = () =>
            request.result.createObjectStore("chat-store");
        request.onerror = () => reject(request.error);
        request.onblocked = () => {
            blocked = true;
            reject(new Error("Conversation storage is unavailable"));
        };
        request.onsuccess = () => {
            const result = request.result;
            if (blocked) {
                result.close();
                return;
            }
            result.onversionchange = () => {
                result.close();
                database = undefined;
            };
            resolve(result);
        };
    });
    return database;
}

function transaction<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore, complete: (value: T) => void) => void,
) {
    return openDatabase().then(
        (db) =>
            new Promise<T>((resolve, reject) => {
                const tx = db.transaction("chat-store", mode);
                let value: T;
                tx.oncomplete = () => resolve(value);
                tx.onabort = () =>
                    reject(
                        tx.error ??
                            new Error(
                                "Conversation was changed in another window",
                            ),
                    );
                work(tx.objectStore("chat-store"), (result) => {
                    value = result;
                });
            }),
    );
}

function conversationEntry(chat: Conversation, meta?: RecordMeta): Entry {
    return {
        id: chat.id,
        isBranch: chat.isBranch,
        status: chat.status,
        title: conversationTitle(chat.history, ""),
        createdAt: meta?.createdAt,
        unread: meta?.unread,
    };
}

function scopedKeys(prefix: string, namespace: string) {
    return IDBKeyRange.bound([prefix, namespace], [prefix, namespace, []]);
}

function readEntries(
    store: IDBObjectStore,
    namespace: string,
    done: (entries: Entry[]) => void,
) {
    const summaries = store.getAll(scopedKeys("chat-index", namespace));
    const keys = store.getAllKeys(scopedKeys("chat-record", namespace));
    keys.onsuccess = () => {
        const indexed = new Map(
            (summaries.result as Entry[]).map((entry) => [entry.id, entry]),
        );
        const entries: Entry[] = [];
        let remaining = keys.result.length;
        if (!remaining) return done(entries);
        const finish = () => {
            if (--remaining === 0) done(entries);
        };

        for (const key of keys.result) {
            const [, , id] = key as string[];
            const cache = indexed.get(id);
            if (cache && validCreationTime(cache.createdAt)) {
                entries.push(cache);
                finish();
                continue;
            }
            const lookup = store.get(key);
            lookup.onsuccess = () => {
                const record = lookup.result as RecordValue | undefined;
                if (record?.chat) {
                    const createdAt = conversationCreatedAt(
                        { ...record.chat, createdAt: record.meta?.createdAt },
                        record.chat.history,
                    );
                    entries.push(
                        conversationEntry(record.chat, {
                            ...record.meta,
                            createdAt,
                            unread: record.meta?.unread ?? cache?.unread,
                        }),
                    );
                }
                finish();
            };
        }
    };
}

const storage = {
    migrateLegacy(scope: string | null, namespace: string) {
        return transaction<void>("readwrite", (store, done) => {
            const legacyKey = "chaty-conversations-v1";
            const request = store.get(legacyKey);
            request.onsuccess = () => {
                const saved = request.result as LegacySnapshot | undefined;
                if (!saved || !Array.isArray(saved.state?.chats))
                    return done(undefined);

                const remaining: Chat[] = [];
                for (const chat of saved.state.chats) {
                    if (
                        chat.scope !== scope ||
                        !chat.id ||
                        !Array.isArray(chat.history)
                    ) {
                        remaining.push(chat);
                        continue;
                    }
                    const key = ["chat-record", namespace, chat.id];
                    const existing = store.getKey(key);
                    existing.onsuccess = () => {
                        if (existing.result !== undefined) return;
                        const conversation: Conversation = {
                            ...chat,
                            draft: EMPTY_INPUT,
                            status: "idle",
                        };
                        const meta = {
                            createdAt: conversationCreatedAt(
                                chat,
                                chat.history,
                            ),
                        };
                        store.put(
                            {
                                revision: 1,
                                chat: snapshot(conversation),
                                meta,
                            } satisfies RecordValue,
                            key,
                        );
                        store.put(conversationEntry(conversation, meta), [
                            "chat-index",
                            namespace,
                            chat.id,
                        ]);
                    };
                }
                // Consume only this scope's legacy chats in the transaction that imports them.
                if (remaining.length === 0) store.delete(legacyKey);
                else if (remaining.length !== saved.state.chats.length) {
                    store.put(
                        {
                            ...saved,
                            state: { ...saved.state, chats: remaining },
                        },
                        legacyKey,
                    );
                }
                done(undefined);
            };
        });
    },
    index(namespace: string) {
        return transaction<Entry[]>("readonly", (store, done) =>
            readEntries(store, namespace, done),
        );
    },
    get(key: IDBValidKey) {
        return transaction<RecordValue | undefined>(
            "readonly",
            (store, done) => {
                const request = store.get(key);
                request.onsuccess = () => done(request.result);
            },
        );
    },
    save(
        key: IDBValidKey[],
        indexKey: IDBValidKey[],
        expected: number,
        chat?: Conversation,
        entry?: Entry,
        viewPosition?: ViewPosition,
    ) {
        return transaction<number>("readwrite", (store, done) => {
            const request = store.get(key);
            request.onsuccess = () => {
                if ((request.result?.revision ?? 0) !== expected) {
                    store.transaction.abort();
                    return;
                }
                const revision = expected + 1;
                if (chat && entry) {
                    const meta: RecordMeta = { ...request.result?.meta };
                    if (entry.createdAt !== undefined)
                        meta.createdAt = entry.createdAt;
                    if (entry.unread) meta.unread = entry.unread;
                    else delete meta.unread;
                    if (viewPosition) meta.viewPosition = viewPosition;
                    store.put(
                        { revision, chat, meta } satisfies RecordValue,
                        key,
                    );
                    store.put(entry, indexKey);
                } else {
                    store.delete(key);
                    store.delete(indexKey);
                }
                done(revision);
            };
        });
    },
    saveViewPosition(key: IDBValidKey[], viewPosition: ViewPosition) {
        return transaction<void>("readwrite", (store, done) => {
            const request = store.get(key);
            request.onsuccess = () => {
                const record = request.result as RecordValue | undefined;
                // Browsing in another tab must not invalidate conversation writes.
                if (record)
                    store.put(
                        {
                            ...record,
                            meta: { ...record.meta, viewPosition },
                        } satisfies RecordValue,
                        key,
                    );
                done(undefined);
            };
        });
    },
};
function snapshot(chat: Conversation): Conversation {
    return {
        id: chat.id,
        scope: chat.scope,
        isBranch: chat.isBranch,
        history: chat.history,
        contextState: chat.contextState,
        contextEvents: chat.contextEvents,
        files: chat.files,
        fileCheckpoints: chat.fileCheckpoints,
        draft: chat.draft,
        status: chat.status,
    };
}

export function createConversations(
    scope: string | null,
    report: (error: unknown) => void,
) {
    const namespace = JSON.stringify(scope);
    const index = createStore<IndexState>()(() => ({
        entries: [],
        active: "",
        loading: true,
        ready: false,
    }));
    const blank = createStore<Conversation | undefined>(() => undefined);
    const records = new Map<string, ReturnType<typeof makeRecord>>();
    const key = (id: string) => ["chat-record", namespace, id];
    const indexKey = (id: string) => ["chat-index", namespace, id];
    let selection = 0;
    let closed = false;
    let viewing: string | undefined;

    const publish = (entry: Entry) =>
        index.setState((state) => {
            const { entries } = state;
            const old = entries.find((item) => item.id === entry.id);
            if (
                old?.status === entry.status &&
                old?.unread === entry.unread &&
                old?.createdAt === entry.createdAt &&
                old?.title === entry.title &&
                old?.isBranch === entry.isBranch
            )
                return state;
            return {
                entries: old
                    ? entries.map((item) =>
                          item.id === entry.id ? entry : item,
                      )
                    : [...entries, entry],
            };
        });

    function makeRecord(
        chat: Conversation,
        initialRevision = 0,
        initialMeta?: RecordMeta,
    ) {
        const store = createStore<Conversation | undefined>(() => chat);
        let revision = initialRevision;
        let meta = initialMeta;
        let pending: Promise<void> = Promise.resolve();
        let lastWrite = pending;
        let dirty = false;
        let pendingPosition: ViewPosition | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let disposed = false;
        const summary = (value: Conversation) => conversationEntry(value, meta);
        const enqueue = (operation: () => Promise<void>) => {
            lastWrite = pending.then(operation);
            pending = lastWrite.catch(() => undefined);
            return lastWrite;
        };
        const write = (value?: Conversation, position?: ViewPosition) => {
            const saved = value && snapshot(value);
            const entry = value && summary(value);
            return enqueue(async () => {
                revision = await storage.save(
                    key(chat.id),
                    indexKey(chat.id),
                    revision,
                    saved,
                    entry,
                    position,
                );
            });
        };
        const flush = () => {
            if (timer) clearTimeout(timer);
            timer = undefined;
            const value = store.getState();
            if (disposed || !value) return lastWrite;
            const position = pendingPosition;
            pendingPosition = undefined;
            if (!dirty)
                return position
                    ? enqueue(() =>
                          storage.saveViewPosition(key(chat.id), position),
                      )
                    : lastWrite;
            dirty = false;
            return write(value, position);
        };
        const scheduleWrite = () => {
            timer ??= setTimeout(() => {
                void flush().catch(report);
            }, 1000);
        };
        return {
            store,
            flush,
            getViewPosition: () => meta?.viewPosition,
            saveViewPosition(position: ViewPosition) {
                if (
                    disposed ||
                    !store.getState()?.history.length ||
                    JSON.stringify(meta?.viewPosition) ===
                        JSON.stringify(position)
                )
                    return;
                meta = { ...meta, viewPosition: position };
                pendingPosition = position;
                scheduleWrite();
            },
            markViewed() {
                const value = store.getState();
                if (disposed || !value || !meta?.unread) return;
                const { unread: _, ...rest } = meta;
                meta = rest;
                publish(summary(value));
                dirty = true;
                void flush().catch(report);
            },
            update(
                apply: (value: Conversation) => Conversation,
                outcome?: Outcome,
            ) {
                const before = store.getState();
                if (!before || disposed) return;
                const after = apply(before);
                if (after === before) return;
                if (
                    outcome &&
                    (viewing !== chat.id || index.getState().active !== chat.id)
                )
                    meta = { ...meta, unread: outcome };
                dirty = true;
                scheduleWrite();
                store.setState(after, true);
                publish(summary(after));
            },
            async remove() {
                clearTimeout(timer);
                const value = store.getState();
                value?.approval?.decide(false);
                value?.abortController?.abort();
                disposed = true;
                try {
                    await write();
                } catch (error) {
                    disposed = false;
                    throw error;
                }
            },
        };
    }

    function add(chat: Chat, draft = EMPTY_INPUT) {
        const initial: Conversation = { ...chat, draft, status: "idle" };
        const record = makeRecord(initial, 0, { createdAt: Date.now() });
        records.set(chat.id, record);
        return record;
    }

    async function initialize() {
        const token = ++selection;
        closed = false;
        index.setState({ ready: false, loading: true });
        try {
            await storage.migrateLegacy(scope, namespace).catch(report);
            const entries = await storage.index(namespace);
            if (closed || token !== selection) return;
            index.setState({
                entries: entries.map((entry) =>
                    isWorking(entry.status)
                        ? { ...entry, status: "failed", unread: "failed" }
                        : entry,
                ),
                ready: true,
            });
        } catch (error) {
            if (token === selection && !closed) report(error);
        } finally {
            if (token === selection && !closed)
                index.setState({ loading: false });
        }
    }

    async function select(id?: string) {
        if (!index.getState().ready || index.getState().loading || closed)
            return;
        if (!id || records.has(id)) {
            index.setState({ active: id ?? "" });
            return;
        }
        const token = ++selection;
        index.setState({ loading: true });
        try {
            const saved = await storage.get(key(id));
            if (closed || token !== selection) return;
            if (!saved) throw new Error("Conversation could not be loaded");
            const chat = saved.chat;
            const interrupted = isWorking(chat.status);
            const indexed = index
                .getState()
                .entries.find((entry) => entry.id === id);
            const createdAt = conversationCreatedAt(
                {
                    ...chat,
                    createdAt: saved.meta?.createdAt ?? indexed?.createdAt,
                },
                chat.history,
            );
            records.set(
                id,
                makeRecord(
                    interrupted ? { ...chat, status: "failed" } : chat,
                    saved.revision,
                    {
                        ...saved.meta,
                        createdAt,
                        unread: interrupted ? "failed" : saved.meta?.unread,
                    },
                ),
            );
            index.setState({ active: id, loading: false });
        } catch (error) {
            if (token !== selection || closed) return;
            index.setState({ loading: false });
            report(error);
        }
    }

    return {
        index,
        initialize,
        select,
        add,
        get: (id: string) => records.get(id),
        view(id: string) {
            if (index.getState().active !== id) return;
            viewing = id;
            records.get(id)?.markViewed();
        },
        leaveView(id: string) {
            if (viewing === id) viewing = undefined;
        },
        activeStore: (id: string) => records.get(id)?.store ?? blank,
        flush() {
            for (const record of records.values())
                void record.flush().catch(report);
        },
        async remove(id: string) {
            const record = records.get(id);
            if (!record) {
                const saved = await storage.get(key(id));
                if (saved)
                    await storage.save(key(id), indexKey(id), saved.revision);
            } else {
                await record.remove();
                records.delete(id);
            }
            index.setState(({ entries, active }) => ({
                entries: entries.filter((entry) => id !== entry.id),
                active: active === id ? "" : active,
            }));
        },
        stop,
        close() {
            closed = true;
            ++selection;
            stop();
        },
    };

    function stop() {
        for (const record of records.values()) {
            const chat = record.store.getState();
            chat?.approval?.decide(false);
            chat?.abortController?.abort();
            if (chat?.pending)
                record.update(
                    (value) => ({
                        ...value,
                        pending: false,
                        approval: undefined,
                        foreground: false,
                        status: "failed",
                        awaitingResponse: false,
                        abortController: undefined,
                    }),
                    "failed",
                );
            void record.flush().catch(report);
        }
    }
}
