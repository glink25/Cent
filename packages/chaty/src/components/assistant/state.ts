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
import type { PendingApproval } from "./turns";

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

type Conversation = Chat & {
    draft: Input;
    status: ChatStatus;
    approval?: PendingApproval;
    foreground?: boolean;
};

type Entry = Pick<Conversation, "id" | "isBranch" | "status"> & {
    title: string;
};
type RecordValue = { revision: number; chat: Conversation };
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

const storage = {
    index(scope: string) {
        return transaction<Entry[]>("readonly", (store, done) => {
            const request = store.getAll(
                IDBKeyRange.bound(
                    ["chat-index", scope],
                    ["chat-index", scope, []],
                ),
            );
            request.onsuccess = () => done(request.result);
        });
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
                    store.put({ revision, chat }, key);
                    store.put(entry, indexKey);
                } else {
                    store.delete(key);
                    store.delete(indexKey);
                }
                done(revision);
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

    function makeRecord(chat: Conversation, initialRevision = 0) {
        const store = createStore<Conversation | undefined>(() => chat);
        let revision = initialRevision;
        let pending: Promise<void> = Promise.resolve();
        let lastWrite = pending;
        let dirty = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let disposed = false;
        const summary = (value: Conversation): Entry => ({
            id: value.id,
            isBranch: value.isBranch,
            status: value.status,
            title: conversationTitle(value.history, ""),
        });
        const publish = (entry: Entry) =>
            index.setState((state) => {
                const { entries } = state;
                const old = entries.find((item) => item.id === entry.id);
                if (
                    old?.status === entry.status &&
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
        const write = (value?: Conversation) => {
            const saved = value && snapshot(value);
            const next = pending.then(async () => {
                revision = await storage.save(
                    key(chat.id),
                    indexKey(chat.id),
                    revision,
                    saved,
                    saved && summary(saved),
                );
            });
            lastWrite = next;
            pending = next.catch(() => undefined);
            return next;
        };
        const flush = () => {
            if (timer) clearTimeout(timer);
            timer = undefined;
            const value = store.getState();
            if (disposed || !value || !dirty) return lastWrite;
            dirty = false;
            return write(value);
        };
        return {
            store,
            flush,
            update(apply: (value: Conversation) => Conversation) {
                const before = store.getState();
                if (!before || disposed) return;
                const after = apply(before);
                if (after === before) return;
                dirty = true;
                store.setState(after, true);
                publish(summary(after));
                timer ??= setTimeout(() => {
                    void flush().catch(report);
                }, 1000);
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
        const record = makeRecord({ ...chat, draft, status: "idle" });
        records.set(chat.id, record);
        return record;
    }

    async function initialize() {
        const token = ++selection;
        closed = false;
        index.setState({ ready: false, loading: true });
        try {
            const entries = await storage.index(namespace);
            if (closed || token !== selection) return;
            index.setState({
                entries: entries.map((entry) =>
                    ["running", "attention"].includes(entry.status)
                        ? { ...entry, status: "failed" }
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
            if (chat.status === "running" || chat.status === "attention")
                chat.status = "failed";
            records.set(id, makeRecord(chat, saved.revision));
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
                record.update((value) => ({
                    ...value,
                    pending: false,
                    approval: undefined,
                    foreground: false,
                    status: "failed",
                    awaitingResponse: false,
                    abortController: undefined,
                }));
            void record.flush().catch(report);
        }
    }
}
