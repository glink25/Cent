import { produce } from "immer";
import type { StateCreator } from "zustand";
import { create } from "zustand";
import type { PersistOptions } from "zustand/middleware";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/shallow";
import type { UserInfo } from "@/api/endpoints/type";
import { loadStorageAPI } from "@/api/storage/dynamic";
import { t } from "@/locale";

const toastLib = import("sonner");

type UserStoreState = {
    avatar_url: string;
    name: string;
    id: number | string;
    loading: boolean;
    expired?: boolean;
    cachedUsers: Record<string, UserInfo>;
    cachedCollaborators: Record<string, UserInfo[]>;
};

type UserStoreActions = {
    updateUserInfo: () => Promise<void>;

    getUserInfo: (login: string) => Promise<UserInfo>;
    getCollaborators: (repo: string) => Promise<UserInfo[]>;
};

type UserStore = UserStoreState & UserStoreActions;

type Persist<S> = (
    config: StateCreator<S>,
    options: PersistOptions<S>,
) => StateCreator<S>;

export const useUserStore = create<UserStore>()(
    (persist as Persist<UserStore>)(
        (set, get) => {
            const loading = Boolean(false);
            const updateUserInfo = async () => {
                const { StorageAPI } = await loadStorageAPI();
                await Promise.resolve();
                set(
                    produce((state) => {
                        state.loading = true;
                    }),
                );
                try {
                    const res = await StorageAPI.getUserInfo();
                    set(
                        produce((state: UserStore) => {
                            state.avatar_url = res.avatar_url;
                            if (!StorageAPI.folderViewer || !state.id) {
                                state.name = res.name;
                                state.id = res.id;
                            }
                            state.expired = undefined;
                        }),
                    );
                } catch (error) {
                    if (StorageAPI.type === "github") throw error;
                    if ((error as Error)?.message.includes("Bad credentials")) {
                        const { toast } = await toastLib;
                        toast.error(
                            t(
                                "token-expired-please-re-login-to-github-from-setting-page",
                            ),
                            {
                                position: "top-center",
                                action: {
                                    label: t("re-login"),
                                    onClick: () => {
                                        StorageAPI.loginWith(StorageAPI.type);
                                    },
                                },
                            },
                        );
                    }
                    if (StorageAPI.type !== "folder") set({ expired: true });
                    throw error;
                } finally {
                    set(
                        produce((state) => {
                            state.loading = false;
                        }),
                    );
                }
            };

            window.addEventListener("cent-github-expired", async () => {
                if (
                    (localStorage.getItem("SYNC_ENDPOINT") ?? "github") !==
                        "github" ||
                    get().expired
                )
                    return;
                set({ expired: true });
                const { toast } = await toastLib;
                const { StorageAPI } = await loadStorageAPI();
                toast.error(
                    t(
                        "token-expired-please-re-login-to-github-from-setting-page",
                    ),
                    {
                        position: "top-center",
                        action: {
                            label: t("re-login"),
                            onClick: () => StorageAPI.loginWith("github"),
                        },
                    },
                );
            });
            window.addEventListener("cent-folder-expired", () => {
                set({ expired: true });
            });
            void updateUserInfo().catch(() => undefined);

            const getUserInfo = async (login: string) => {
                const run = async () => {
                    const { StorageAPI } = await loadStorageAPI();
                    const res = await StorageAPI.getUserInfo(login);
                    const info = {
                        avatar_url: res.avatar_url,
                        name: res.name,
                        id: res.id,
                    };
                    set(
                        produce((state: UserStore) => {
                            state.cachedUsers[login] = info;
                        }),
                    );
                    return res;
                };
                const cachedUsers = get().cachedUsers;
                if (cachedUsers[login]) {
                    run();
                    return cachedUsers[login];
                }

                return run();
            };

            const getCollaborators = async (repo: string) => {
                const run = async () => {
                    const { StorageAPI } = await loadStorageAPI();
                    const res = await StorageAPI.getCollaborators(repo);
                    set(
                        produce((state: UserStore) => {
                            state.cachedCollaborators[repo] = res;
                        }),
                    );
                    return res;
                };
                if (localStorage.getItem("SYNC_ENDPOINT") === "folder")
                    return run();
                const cachedCollaborators = get().cachedCollaborators;
                if (cachedCollaborators[repo]) {
                    run();
                    return cachedCollaborators[repo];
                }
                return run();
            };
            return {
                loading,
                avatar_url: "",
                login: "",
                name: "",
                id: 0,
                updateUserInfo,
                getUserInfo,
                getCollaborators,
                cachedUsers: {},
                cachedCollaborators: {},
            };
        },
        {
            name: "user-store",
            storage: createJSONStorage(() => localStorage),
            // A previous network failure must not restore a stale GitHub warning.
            merge: (saved, state) => {
                const merged = { ...state, ...(saved as Partial<UserStore>) };
                if (
                    (localStorage.getItem("SYNC_ENDPOINT") ?? "github") ===
                    "github"
                )
                    merged.expired = undefined;
                return merged;
            },
            version: 0,
        },
    ),
);

export const useIsLogin = () => {
    const isLogin = useUserStore(
        useShallow((state) => state.id !== -1 && Boolean(state.id)),
    );
    return isLogin;
};
