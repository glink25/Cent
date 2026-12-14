import { produce } from "immer";
import { merge } from "lodash-es";
import { v4 } from "uuid";
import { create } from "zustand";
import type { UserInfo } from "@/api/endpoints/type";
import { loadStorageAPI } from "@/api/storage/dynamic";
import { showBookGuide } from "@/components/book/util";
import type { Action, Full, OutputType } from "@/database/stash";
import type { Bill, GlobalMeta, PersonalMeta } from "@/ledger/type";
import { t } from "@/locale";
import { useBookStore } from "./book";
import { useUserStore } from "./user";

const toastLib = import("sonner");

export type EditBill = Omit<OutputType<Bill>, "id" | "creatorId"> & {
    id?: Bill["id"];
    creatorId?: Bill["creatorId"];
};

type LedgerStoreState = {
    /** 首页预览或已加载的全量账单。使用 refreshBillList 请求全量。 */
    bills: OutputType<Bill>[];
    actions: Action<Bill>[];
    infos?: {
        meta: GlobalMeta;
        creators?: (UserInfo & { originalName: string })[];
    };

    loading: boolean;
    sync: /** 等待同步 */
        | "wait"
        /** 正在同步*/
        | "syncing"
        /** 同步成功*/
        | "success"
        /** 同步失败*/
        | "failed";
};

type LedgerStoreActions = {
    addBill: (entry: Omit<Bill, "id" | "creatorId">) => Promise<void>;
    addBills: (entries: Omit<Bill, "id" | "creatorId">[]) => Promise<void>;
    removeBills: (ids: Bill["id"][]) => Promise<void>;
    removeBill: (id: Bill["id"]) => Promise<void>;
    updateBill: (
        id: Bill["id"],
        entry: Omit<Bill, "id" | "creatorId">,
    ) => Promise<void>;
    updateBills: (
        entires: { id: Bill["id"]; entry: Omit<Bill, "id" | "creatorId"> }[],
    ) => Promise<void>;
    refreshBillList: () => Promise<Full<Bill>[]>;
    initCurrentBook: () => Promise<void>;

    updateGlobalMeta: (
        v: Partial<GlobalMeta> | ((prev: GlobalMeta) => GlobalMeta),
    ) => Promise<void>;
    updatePersonalMeta: (
        v: Partial<PersonalMeta> | ((prev: PersonalMeta) => PersonalMeta),
    ) => Promise<void>;
};

type LedgerStore = LedgerStoreState & LedgerStoreActions;

const MIN_SIZE = 200;

const metadataWrites = new Map<string, Promise<unknown>>();

export function serializeLedgerMetadata<T>(
    bookId: string,
    write: () => Promise<T>,
) {
    const pending = (metadataWrites.get(bookId) ?? Promise.resolve()).then(
        write,
        write,
    );
    const complete = () => {
        if (metadataWrites.get(bookId) === pending)
            metadataWrites.delete(bookId);
    };
    metadataWrites.set(bookId, pending);
    void pending.then(complete, complete);
    return pending;
}

export const useLedgerStore = create<LedgerStore>()((set) => {
    const getCurrentFullRepoName = () => {
        const id = useBookStore.getState().currentBookId;
        if (id === undefined) {
            throw new Error("currentBookId not found");
        }
        return id;
    };

    const newBillLoad = (repo?: string) => ({
        repo,
        revision: 0,
        request: 0,
        wantsFull: false,
        fullRequest: undefined as Promise<Full<Bill>[]> | undefined,
    });
    let billLoad = newBillLoad();

    const updateBillList = async (limit?: number, changed = false) => {
        const repo = getCurrentFullRepoName();
        if (billLoad.repo !== repo) billLoad = newBillLoad(repo);
        const load = billLoad;
        if (changed) load.revision++;
        if (limit === undefined) load.wantsFull = true;
        if (load.fullRequest) return load.fullRequest;

        const full = load.wantsFull;
        const request = ++load.request;
        const isCurrent = () =>
            billLoad === load &&
            load.request === request &&
            useBookStore.getState().currentBookId === repo;

        const read = async () => {
            try {
                const { StorageDeferredAPI } = await loadStorageAPI();
                while (true) {
                    const revision = load.revision;
                    const [bills, info] = await Promise.all([
                        full || limit === undefined
                            ? StorageDeferredAPI.filter(repo, {})
                            : StorageDeferredAPI.truncate(repo, limit),
                        StorageDeferredAPI.getInfo(repo),
                    ]);
                    if (!isCurrent()) return bills;
                    if (revision !== load.revision) continue;
                    set((state) => ({
                        bills,
                        infos: { ...state.infos, ...info },
                    }));
                    if (revision !== load.revision) continue;
                    void useUserStore
                        .getState()
                        .getCollaborators(repo)
                        .then((creators) => {
                            if (!isCurrent() || revision !== load.revision)
                                return;
                            set(
                                produce((state: LedgerStore) => {
                                    if (!state.infos) return;
                                    const uid = useUserStore.getState().id;
                                    const names =
                                        state.infos.meta.personal?.[uid]?.names;
                                    state.infos.creators = (creators ?? []).map(
                                        (c) => ({
                                            ...c,
                                            originalName: c.name,
                                            name: names?.[c.id] ?? c.name,
                                        }),
                                    );
                                }),
                            );
                        })
                        .catch(() => {});
                    return bills;
                }
            } finally {
                if (full) load.fullRequest = undefined;
            }
        };
        if (!full) return read();
        load.fullRequest = read();
        return load.fullRequest;
    };

    const init = async () => {
        const { StorageAPI } = await loadStorageAPI();
        await Promise.resolve();
        set(
            produce((state: LedgerStoreState) => {
                state.loading = true;
            }),
        );
        try {
            const currentBookId = useBookStore.getState().currentBookId;
            if (!currentBookId) {
                return;
            }
            if (!StorageAPI.folderViewer) await updateBillList(MIN_SIZE);
            await StorageAPI.initBook(currentBookId);
            if (useBookStore.getState().currentBookId !== currentBookId) return;
            if (StorageAPI.folderViewer) {
                const id = await StorageAPI.folderViewer(currentBookId);
                if (useBookStore.getState().currentBookId !== currentBookId)
                    return;
                useUserStore.setState({
                    id,
                    name: String(id),
                    avatar_url: "/icon.png",
                });
            }
            await updateBillList(MIN_SIZE, true);
            StorageAPI.toSync();
        } catch (err) {
            if ((err as any)?.status === 404) {
                const { toast } = await toastLib;
                toast.error(
                    t(
                        "Repo not found, maybe it was deleted, please select another book",
                    ),
                    {
                        position: "top-center",
                        action: {
                            label: t("Go"),
                            onClick: () => {
                                showBookGuide();
                            },
                        },
                    },
                );
            }
        } finally {
            set(
                produce((state: LedgerStoreState) => {
                    state.loading = false;
                }),
            );
        }
    };
    init();

    // no more needed because location.reload subscribe changes
    // useBookStore.subscribe(async (state, prev) => {
    //     const { currentBookId } = state;
    //     if (!currentBookId) {
    //         return;
    //     }
    //     if (currentBookId === prev.currentBookId) {
    //         return;
    //     }
    //     set(
    //         produce((state: LedgerStoreState) => {
    //             state.loading = true;
    //         }),
    //     );
    //     try {
    //         const { StorageAPI } = await loadStorageAPI();
    //         await StorageAPI.initBook(currentBookId);
    //         await init();
    //     } finally {
    //         set(
    //             produce((state: LedgerStoreState) => {
    //                 state.loading = false;
    //             }),
    //         );
    //     }
    // });

    loadStorageAPI().then(({ StorageAPI }) => {
        StorageAPI.onChange(({ bookId }) => {
            if (useBookStore.getState().currentBookId !== bookId) return;
            void updateBillList(MIN_SIZE, true).catch(console.error);
            StorageAPI.getIsNeedSync().then((needSync) => {
                if (needSync) {
                    set(
                        produce((state: LedgerStoreState) => {
                            state.sync = "wait";
                        }),
                    );
                }
            });
        });

        StorageAPI.onSync(async (finished) => {
            set(
                produce((state: LedgerStoreState) => {
                    state.sync = "syncing";
                }),
            );
            console.log("start sync");
            try {
                await finished;
                set(
                    produce((state: LedgerStoreState) => {
                        state.sync = "success";
                    }),
                );
                console.log("sync success");
            } catch (error) {
                console.error("sync error", error);
                set(
                    produce((state: LedgerStoreState) => {
                        state.sync = "failed";
                    }),
                );
            }
        });
    });

    const removeBills: LedgerStoreActions["removeBills"] = async (ids) => {
        const { StorageAPI } = await loadStorageAPI();
        const repo = getCurrentFullRepoName();
        const collection = `${useUserStore.getState().id}`;
        await StorageAPI.batch(
            repo,
            ids.map((id) => ({
                type: "delete",
                value: id,
            })),
        );
    };
    const updateBills: LedgerStoreActions["updateBills"] = async (entries) => {
        const { StorageAPI } = await loadStorageAPI();
        const repo = getCurrentFullRepoName();
        const collection = `${useUserStore.getState().id}`;
        const creatorId = useUserStore.getState().id;
        await StorageAPI.batch(
            repo,
            entries.map(({ id, entry: v }) => {
                return {
                    type: "update",
                    value: {
                        id,
                        ...v,
                        amount: Math.abs(v.amount),
                        creatorId,
                    },
                };
            }),
        );
    };

    const addBills: LedgerStoreActions["addBills"] = async (entries) => {
        const { StorageAPI } = await loadStorageAPI();
        const repo = getCurrentFullRepoName();
        const creatorId = useUserStore.getState().id;
        StorageAPI.batch(
            repo,
            entries.map((v) => {
                return {
                    type: "update",
                    value: {
                        ...v,
                        amount: Math.abs(v.amount),
                        creatorId,
                        id: v4(),
                    },
                };
            }),
        );
    };

    return {
        loading: false,
        sync: "success" as LedgerStore["sync"],
        bills: [],
        actions: [],
        pendingCursor: undefined,
        initCurrentBook: init,
        refreshBillList: updateBillList,
        removeBills,
        removeBill: async (id) => {
            return removeBills([id]);
        },
        addBill: (v) => {
            return addBills([v]);
        },
        addBills,
        updateBills,
        updateBill: async (id, entry) => {
            return updateBills([{ id, entry }]);
        },
        updateGlobalMeta: async (v) => {
            const repo = getCurrentFullRepoName();
            return serializeLedgerMetadata(repo, async () => {
                const { StorageAPI } = await loadStorageAPI();
                const prevMeta = await StorageAPI.getMeta(repo);
                const newMeta =
                    typeof v === "function" ? v(prevMeta) : merge(prevMeta, v);
                await StorageAPI.batch(repo, [
                    { type: "meta", metaValue: newMeta },
                ]);
            });
        },
        updatePersonalMeta: async (v) => {
            const repo = getCurrentFullRepoName();
            const uid = useUserStore.getState().id;
            return serializeLedgerMetadata(repo, async () => {
                const { StorageAPI } = await loadStorageAPI();
                if (
                    useBookStore.getState().currentBookId !== repo ||
                    useUserStore.getState().id !== uid
                ) {
                    throw new Error("Ledger or account changed");
                }
                const prevMeta = (await StorageAPI.getMeta(repo)) ?? {};
                if (
                    useBookStore.getState().currentBookId !== repo ||
                    useUserStore.getState().id !== uid
                ) {
                    throw new Error("Ledger or account changed");
                }
                const personalMeta = prevMeta.personal?.[uid] ?? {};
                const updated =
                    typeof v === "function"
                        ? v(personalMeta)
                        : { ...personalMeta, ...v };
                await StorageAPI.batch(repo, [
                    {
                        type: "meta",
                        metaValue: {
                            ...prevMeta,
                            personal: { ...prevMeta.personal, [uid]: updated },
                        },
                    },
                ]);
            });
        },
    };
});
