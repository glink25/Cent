import { mergeReferences } from "@glink25/agent-core/assistant/references";
import {
    recordStreamTiming,
    streamBudget,
} from "@glink25/agent-core/assistant/stream-scheduling";
import {
    createContext,
    type Dispatch,
    memo,
    type ReactNode,
    type RefObject,
    type SetStateAction,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { toast } from "sonner";
import { useStore } from "zustand";
import { shallow } from "zustand/shallow";
import {
    type ApproveChange,
    type ChangeReceipt,
    type ConversationReference,
    createSession,
    createUserMessage,
    type History,
    type Message,
    type TurnResult,
} from "../../assistant";
import { showFilePicker } from "../file-picker";
import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { ClipboardContext } from "./clipboard";
import {
    branchConversation,
    conversationTitle,
    hasCurrentResponse,
} from "./conversation";
import { conversationDateLabel, groupConversations } from "./conversation-list";
import { downloadFile, fileFromReply } from "./file-download";
import { I18nProvider, useI18n } from "./i18n";
import { decideEnter } from "./ime-enter";
import type { RuntimeConfig } from "./runtime";
import {
    type Chat,
    chatIndicator,
    createConversations,
    EMPTY_INPUT,
    type Input,
} from "./state";
import { streamUpdates } from "./stream-updates";
import { applyThemePreference } from "./theme";
import { useTranscriptPosition } from "./transcript-position";
import { changeReceiptFrom, toolError } from "./turn-model";
import { ConversationTurns, type PendingApproval } from "./turns";

type AssistantContext = {
    input: Input;
    approval?: PendingApproval;
    setInput: Dispatch<SetStateAction<Input>>;
    conversations: ReturnType<typeof createConversations>;
    loading: boolean;
    ready: boolean;
    visible: boolean;
    scrollToTopRef: RefObject<(() => void) | undefined>;
    currentChatId: string;
    setCurrentChatId: (id?: string) => void;
    runtime: RuntimeConfig;
    selectedConfigId?: string;
    setSelectedConfigId: (configId: string) => void;
    canSend: boolean;
    send: (nextInput?: Input) => void;
    abortCurrentChat: () => void;
    branchFromReply: (message: Message) => boolean;
    rerunToolCall: (messageIndex: number) => void;
};

const AssistantContext = createContext<AssistantContext | null>(null);

const useAssistantContext = () => {
    const ctx = useContext(AssistantContext);
    if (!ctx) {
        throw new Error("AssistantContext init failed");
    }
    return ctx;
};

function createChatId() {
    return (
        globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
    );
}

function normalizeHistory(history: History, previous: History): History {
    const byId = new Map(previous.map((message) => [message.id, message]));
    const messages = history.map((message, index) => {
        const normalized = message.id
            ? message
            : {
                  ...message,
                  id:
                      previous[index]?.id ??
                      `${message.role}-${index}-${message.raw.slice(0, 48)}`,
              };
        const old = byId.get(normalized.id);
        if (!old || old.role !== normalized.role) return normalized;
        if (old === normalized || shallow(old, normalized)) return old;
        if (
            old.role === "assistant" &&
            normalized.role === "assistant" &&
            shallow(old.formatted, normalized.formatted) &&
            shallow(old, { ...normalized, formatted: old.formatted })
        )
            return old;
        return normalized;
    });
    return messages.length === previous.length &&
        messages.every((message, index) => message === previous[index])
        ? previous
        : messages;
}

function isAbortError(error: unknown) {
    return (
        (error instanceof DOMException && error.name === "AbortError") ||
        (error instanceof Error && error.name === "AbortError")
    );
}

function ScopedRoot({
    children,
    runtime,
    selectedConfigId: controlledConfigId,
    onConfigChange,
    references,
    onReferencesConsumed,
    visible = true,
}: {
    children?: ReactNode;
    runtime: RuntimeConfig;
    visible?: boolean;
    /** 受控的模型选择。传入时由宿主托管（如 cent 写回 ledger）；不传则内部管理。 */
    selectedConfigId?: string;
    onConfigChange?: (configId: string) => void;
    references?: ConversationReference[];
    onReferencesConsumed?: () => void;
}) {
    const scope = runtime.scope ?? null;
    const [conversations] = useState(() =>
        createConversations(scope, showError),
    );
    const {
        active: currentChatId,
        ready,
        loading,
    } = useStore(conversations.index);
    const current = useStore(conversations.activeStore(currentChatId));
    const scrollToTopRef = useRef<(() => void) | undefined>(undefined);
    const input = current?.draft ?? EMPTY_INPUT;
    const approval = current?.approval;
    const setInput = useCallback<Dispatch<SetStateAction<Input>>>(
        (apply) => {
            conversations.get(currentChatId)?.update((chat) => {
                const draft =
                    typeof apply === "function" ? apply(chat.draft) : apply;
                return draft === chat.draft ? chat : { ...chat, draft };
            });
        },
        [conversations, currentChatId],
    );
    const setCurrentChatId = useCallback(
        (id?: string) => {
            const state = conversations.index.getState();
            if (!state.ready || state.loading) return;
            if (!id) {
                id = createChatId();
                conversations.add({ id, scope, history: [] });
            }
            void conversations.select(id);
        },
        [conversations, scope],
    );
    useEffect(() => {
        void conversations.initialize();
        return () => conversations.close();
    }, [conversations]);
    useEffect(() => {
        if (ready && !loading && !currentChatId) setCurrentChatId();
    }, [ready, loading, currentChatId, setCurrentChatId]);

    const deliveries = useRef(
        new Map<
            string,
            {
                delivery: { id: string; references: ConversationReference[] };
                acknowledge: () => void;
            }
        >(),
    );
    const applyDeliveries = useCallback(() => {
        const { active, loading } = conversations.index.getState();
        const record = conversations.get(active);
        if (loading || !record) return;
        const queued = [...deliveries.current.values()];
        deliveries.current.clear();
        for (const { delivery, acknowledge } of queued) {
            record.update((chat) => ({
                ...chat,
                draft: {
                    ...chat.draft,
                    references: mergeReferences([
                        ...(chat.draft.references ?? []),
                        ...delivery.references.filter(
                            (ref) => ref.hostScope === runtime.scope,
                        ),
                    ]),
                },
            }));
            void record.flush().then(acknowledge, showError);
        }
    }, [conversations, runtime.scope]);
    useEffect(
        () =>
            runtime.subscribeReferenceDeliveries?.((delivery, acknowledge) => {
                deliveries.current.set(delivery.id, { delivery, acknowledge });
                applyDeliveries();
            }),
        [runtime.subscribeReferenceDeliveries, applyDeliveries],
    );
    useEffect(() => {
        if (ready && !loading && currentChatId) applyDeliveries();
    }, [ready, loading, currentChatId, applyDeliveries]);
    useEffect(() => {
        const stop = () => conversations.stop();
        const save = () => {
            if (document.visibilityState === "hidden") conversations.flush();
        };
        window.addEventListener("chaty:assistant-hidden", stop);
        window.addEventListener("pagehide", stop);
        document.addEventListener("visibilitychange", save);
        return () => {
            window.removeEventListener("chaty:assistant-hidden", stop);
            window.removeEventListener("pagehide", stop);
            document.removeEventListener("visibilitychange", save);
        };
    }, [conversations]);
    useEffect(() => {
        if (!visible) conversations.stop();
    }, [visible, conversations]);

    const initialConfigId = useMemo(() => {
        const fallbackConfigId = runtime.configs[0]?.id;
        return runtime.configs.some(
            (config) => config.id === runtime.defaultConfigId,
        )
            ? runtime.defaultConfigId
            : fallbackConfigId;
    }, [runtime.defaultConfigId, runtime.configs]);
    const [internalConfigId, setInternalConfigId] = useState(initialConfigId);
    const isConfigControlled = controlledConfigId !== undefined;
    const selectedConfigId = isConfigControlled
        ? controlledConfigId
        : internalConfigId;
    const setSelectedConfigId = useCallback(
        (configId: string) => {
            if (!isConfigControlled) {
                setInternalConfigId(configId);
            }
            onConfigChange?.(configId);
        },
        [isConfigControlled, onConfigChange],
    );
    const readCurrentChat = useCallback(
        () => conversations.get(currentChatId)?.store.getState(),
        [conversations, currentChatId],
    );
    useEffect(
        () =>
            runtime.hostManagedTheme
                ? undefined
                : applyThemePreference(runtime.theme),
        [runtime.theme, runtime.hostManagedTheme],
    );
    useEffect(() => {
        if (!references?.length || !ready || loading || !currentChatId) return;
        setInput((value) => ({
            ...value,
            references: mergeReferences([
                ...(value.references ?? []),
                ...references,
            ]),
        }));
        onReferencesConsumed?.();
    }, [
        references,
        ready,
        loading,
        currentChatId,
        setInput,
        onReferencesConsumed,
    ]);

    const canSend =
        ready &&
        !loading &&
        !!current &&
        !current.pending &&
        Boolean(
            input.assets.length ||
                input.references?.length ||
                input.text.trim(),
        );

    const send = useCallback(
        async (nextInput?: Input) => {
            const selection = conversations.index.getState();
            if (
                !selection.ready ||
                selection.loading ||
                selection.active !== currentChatId ||
                !visible
            )
                return;
            const record = conversations.get(currentChatId);
            const prevChat = record?.store.getState();
            if (!record || !prevChat || prevChat.pending) return;
            const payload = nextInput ?? prevChat.draft;
            const text = payload.text.trim();
            if (!payload.assets.length && !payload.references?.length && !text)
                return;
            const controller = new AbortController();
            const update = (
                apply: Parameters<typeof record.update>[0],
                outcome?: Parameters<typeof record.update>[1],
            ) =>
                record.update(
                    (chat) =>
                        chat.abortController === owner ? apply(chat) : chat,
                    outcome,
                );
            const owner = { abort: () => controller.abort() };
            let approvalQueue: Promise<unknown> = Promise.resolve();
            const requestApproval = (
                proposal: PendingApproval["proposal"],
                signal?: AbortSignal,
                call?: PendingApproval["call"],
            ): ReturnType<ApproveChange> => {
                if (signal?.aborted || controller.signal.aborted)
                    return Promise.resolve({ approved: false });
                return new Promise((resolve) => {
                    const decide = (approved: boolean, remember?: boolean) => {
                        if (
                            record.store.getState()?.approval?.decide !== decide
                        )
                            return;
                        clearTimeout(timeout);
                        signal?.removeEventListener("abort", cancel);
                        controller.signal.removeEventListener("abort", cancel);
                        update((chat) => ({
                            ...chat,
                            approval: undefined,
                            status: chat.foreground ? "attention" : "running",
                        }));
                        resolve({ approved, remember });
                    };
                    const cancel = () => decide(false);
                    const timeout = setTimeout(cancel, 120_000);
                    signal?.addEventListener("abort", cancel, { once: true });
                    controller.signal.addEventListener("abort", cancel, {
                        once: true,
                    });
                    updates.flush();
                    update((chat) => ({
                        ...chat,
                        approval: { proposal, decide, call },
                        status: "attention",
                    }));
                    if (record.store.getState()?.approval?.decide !== decide) {
                        clearTimeout(timeout);
                        signal?.removeEventListener("abort", cancel);
                        controller.signal.removeEventListener("abort", cancel);
                        resolve({ approved: false });
                        return;
                    }
                    void record.flush().catch(showError);
                });
            };
            const review: typeof requestApproval = (...args) => {
                const next = approvalQueue.then(() => requestApproval(...args));
                approvalQueue = next.catch(() => undefined);
                return next;
            };
            const waitForForeground = async (signal?: AbortSignal) => {
                const execution = signal
                    ? AbortSignal.any([controller.signal, signal])
                    : controller.signal;
                const isForeground = () => {
                    const selection = conversations.index.getState();
                    return (
                        selection.active === currentChatId && !selection.loading
                    );
                };
                execution.throwIfAborted();
                if (isForeground()) return;
                update((chat) => ({
                    ...chat,
                    foreground: true,
                    status: "attention",
                }));
                try {
                    await new Promise<void>((resolve, reject) => {
                        const abort = () =>
                            finish(() => reject(execution.reason));
                        const finish = (done: () => void) => {
                            unsubscribe();
                            execution.removeEventListener("abort", abort);
                            done();
                        };
                        const unsubscribe = conversations.index.subscribe(
                            () => {
                                if (isForeground()) finish(resolve);
                            },
                        );
                        execution.addEventListener("abort", abort, {
                            once: true,
                        });
                        if (execution.aborted) abort();
                        else if (isForeground()) finish(resolve);
                    });
                } finally {
                    update((chat) => ({
                        ...chat,
                        foreground: false,
                        status: chat.approval ? "attention" : "running",
                    }));
                }
            };
            const session = createSession({
                history: prevChat.history,
                contextState: prevChat.contextState,
                ...runtime,
                configId: selectedConfigId,
                playgroundFiles: {
                    read: () => {
                        const chat = record.store.getState();
                        if (
                            !chat?.pending ||
                            controller.signal.aborted ||
                            chat.abortController !== owner
                        )
                            throw new Error("Conversation is closed");
                        return chat.files ?? {};
                    },
                    update: (apply) => {
                        controller.signal.throwIfAborted();
                        update((chat) => ({
                            ...chat,
                            files: apply(chat.files ?? {}),
                        }));
                    },
                },
                waitForForeground,
                authorizeTool: review,
                approveChange: review,
            });
            let accepted = false;
            let deferredNotified = false;
            const turnStarted = Date.now();
            let lastChunk: TurnResult | undefined;
            const reportedErrors = new Set<Message>();
            const yieldIfBusy = streamBudget();
            const updates = streamUpdates<TurnResult>((chunk) => {
                update((prev) => {
                    if (!prev.pending) return prev;
                    const history = accepted
                        ? normalizeHistory(chunk.history, prev.history)
                        : prev.history;
                    const message = history.findLast(
                        (item) => item.role === "assistant",
                    );
                    const length =
                        message?.role === "assistant"
                            ? (message.formatted.answer?.length ?? 0) +
                              (message.formatted.thought?.length ?? 0)
                            : 0;
                    recordStreamTiming("commit", length, {
                        source: chunk,
                        target: history,
                    });
                    const reply =
                        chunk.status === "completed" ? message : undefined;
                    const fileCheckpoints =
                        reply?.id && prev.files
                            ? {
                                  ...prev.fileCheckpoints,
                                  [reply.id]: prev.files,
                              }
                            : prev.fileCheckpoints;
                    return {
                        ...prev,
                        draft:
                            accepted && prev.draft === payload
                                ? EMPTY_INPUT
                                : prev.draft,
                        history,
                        fileCheckpoints,
                        activeTool: chunk.activeTool,
                        activity: chunk.activity,
                        contextState: chunk.contextState,
                        pendingContextEvent:
                            chunk.contextStatus === "compacting"
                                ? chunk.contextEvent
                                : undefined,
                        contextEvents:
                            chunk.contextEvent?.summary &&
                            !prev.contextEvents?.some(
                                (event) => event.id === chunk.contextEvent?.id,
                            )
                                ? [
                                      ...(prev.contextEvents ??
                                          (prev.contextState &&
                                          prev.contextState !==
                                              chunk.contextState
                                              ? [
                                                    {
                                                        id: `legacy-${prev.contextState.coveredThroughId}`,
                                                        anchorId:
                                                            prev.contextState
                                                                .coveredThroughId,
                                                        summary:
                                                            prev.contextState
                                                                .summary,
                                                    },
                                                ]
                                              : [])),
                                      chunk.contextEvent,
                                  ]
                                : prev.contextEvents,
                        contextStatus: chunk.contextStatus,
                        contextMetrics: chunk.contextMetrics,
                        awaitingResponse: !accepted,
                    };
                });
            });

            const settle = (
                turnStatus: "completed" | "failed" | "cancelled" = "completed",
            ) => {
                updates.flush();
                updates.cancel();
                update(
                    (prev) => ({
                        ...prev,
                        pending: false,
                        status:
                            turnStatus === "completed" ? "completed" : "failed",
                        approval: undefined,
                        awaitingResponse: false,
                        contextStatus: undefined,
                        pendingContextEvent: undefined,
                        history: prev.history.map((message) =>
                            message.role === "user" &&
                            message.id === userMessage.id
                                ? {
                                      ...message,
                                      elapsedMs: Date.now() - turnStarted,
                                      turnStatus,
                                  }
                                : message,
                        ),
                        activity: undefined,
                        turnStartedAt: undefined,
                        activeTool: undefined,
                        abortController: undefined,
                    }),
                    turnStatus === "failed" ||
                        (turnStatus === "completed" && accepted)
                        ? turnStatus
                        : undefined,
                );
                void record.flush().catch(showError);
            };

            const userMessage = {
                ...createUserMessage(text, payload.assets),
                id: createChatId(),
                references: payload.references,
            };
            record.update((chat) => ({
                ...chat,
                pending: true,
                status: "running",
                awaitingResponse: true,
                turnStartedAt: turnStarted,
                latestTurnId: userMessage.id,
                abortController: owner,
            }));
            try {
                controller.signal.throwIfAborted();
                const request = session({ userMessage });
                const abort = () => request.abort();
                controller.signal.addEventListener("abort", abort, {
                    once: true,
                });
                if (controller.signal.aborted) abort();
                const stream = await request;
                for await (const chunk of stream) {
                    if (controller.signal.aborted) break;
                    for (const message of chunk.history.slice(
                        prevChat.history.length,
                    )) {
                        if (
                            message.role !== "tool" ||
                            reportedErrors.has(message)
                        )
                            continue;
                        const error = toolError(message);
                        if (error === undefined) continue;
                        reportedErrors.add(message);
                        console.warn(
                            "[Chaty] Tool execution failed",
                            message.formatted.name,
                            error,
                        );
                    }
                    if (chunk.contextStatus === "compacting")
                        deferredNotified = false;
                    if (
                        chunk.contextStatus === "deferred" &&
                        !deferredNotified
                    ) {
                        deferredNotified = true;
                        toast.info(
                            runtime.locale === "zh"
                                ? "暂未能整理较早对话，继续使用原始上下文。"
                                : "Could not summarize; continuing with the original context.",
                        );
                    }
                    const firstResponse =
                        !accepted &&
                        chunk.status !== "failed" &&
                        chunk.status !== "cancelled" &&
                        hasCurrentResponse(chunk.history);
                    if (firstResponse) accepted = true;
                    const immediate =
                        firstResponse ||
                        chunk.status !== "running" ||
                        chunk.activity?.phase !== lastChunk?.activity?.phase ||
                        chunk.activity?.callId !==
                            lastChunk?.activity?.callId ||
                        chunk.activity?.messageId !==
                            lastChunk?.activity?.messageId ||
                        chunk.activeTool !== lastChunk?.activeTool ||
                        chunk.activity?.operation?.path !==
                            lastChunk?.activity?.operation?.path ||
                        chunk.activity?.operations?.length !==
                            lastChunk?.activity?.operations?.length ||
                        chunk.contextStatus !== lastChunk?.contextStatus ||
                        !!chunk.contextEvent ||
                        (chunk.history.at(-1)?.role === "tool" &&
                            chunk.history.at(-1) !== lastChunk?.history.at(-1));
                    updates.push(chunk, immediate);
                    if (immediate) void record.flush().catch(showError);
                    lastChunk = chunk;
                    const pause = yieldIfBusy();
                    if (pause) await pause;
                }
                settle(
                    controller.signal.aborted
                        ? "cancelled"
                        : lastChunk?.status !== "completed"
                          ? "failed"
                          : "completed",
                );
            } catch (error) {
                const cancelled =
                    controller.signal.aborted && isAbortError(error);
                settle(cancelled ? "cancelled" : "failed");
                if (cancelled) {
                    toast.info(
                        runtime.locale === "zh"
                            ? "已停止。已经完成的操作不会自动撤销。"
                            : "Stopped. Completed operations have not been undone.",
                    );
                    return;
                }
                const message =
                    error instanceof Error ? error.message : String(error);
                toast.error(message);
            } finally {
                updates.cancel();
            }
        },
        [conversations, currentChatId, runtime, selectedConfigId, visible],
    );

    const abortCurrentChat = useCallback(() => {
        if (!currentChatId) {
            return;
        }
        const chat = readCurrentChat();
        chat?.abortController?.abort();
    }, [currentChatId, readCurrentChat]);

    const branchFromReply = useCallback(
        (message: Message) => {
            const source = readCurrentChat();
            if (!source) return false;
            const branch = branchConversation(source, message, createChatId());
            if (!branch) return false;
            const record = conversations.add(branch);
            record.update((chat) => ({ ...chat, status: "completed" }));
            void record.flush().catch(showError);
            setCurrentChatId(branch.id);
            return true;
        },
        [readCurrentChat, conversations, setCurrentChatId],
    );

    const rerunToolCall = useCallback(
        async (messageIndex: number) => {
            const chat = readCurrentChat();
            if (!chat) {
                return;
            }
            const session = createSession({
                history: chat.history,
                ...runtime,
                configId: selectedConfigId,
            });
            try {
                await session.rerunToolCall(messageIndex);
            } catch (error) {
                console.warn("[Chaty] Could not rerun tool", error);
            }
        },
        [readCurrentChat, runtime, selectedConfigId],
    );

    const ctx = useMemo(
        () => ({
            approval,
            input,
            setInput,
            conversations,
            loading,
            ready,
            visible,
            scrollToTopRef,
            currentChatId,
            setCurrentChatId,
            runtime,
            selectedConfigId,
            setSelectedConfigId,
            canSend,
            send,
            abortCurrentChat,
            branchFromReply,
            rerunToolCall,
        }),
        [
            approval,
            input,
            setInput,
            conversations,
            loading,
            ready,
            visible,
            currentChatId,
            setCurrentChatId,
            runtime,
            selectedConfigId,
            setSelectedConfigId,
            canSend,
            send,
            abortCurrentChat,
            branchFromReply,
            rerunToolCall,
        ],
    );

    // Root 只提供 context（不包裹布局 div），以便宿主以 compound 方式把按钮、
    // 弹层等任意子节点放进 Root 而不被额外的全尺寸容器影响布局。聊天界面的
    // 背景与尺寸由 Content 自身承载。
    return (
        <I18nProvider locale={runtime.locale}>
            <ClipboardContext.Provider value={runtime.copyText}>
                <AssistantContext.Provider value={ctx}>
                    {children}
                </AssistantContext.Provider>
            </ClipboardContext.Provider>
        </I18nProvider>
    );
}

function showError(error: unknown) {
    const message =
        error != null &&
        typeof error === "object" &&
        "message" in error &&
        typeof error.message === "string"
            ? error.message
            : typeof error === "string"
              ? error
              : (JSON.stringify(error) ?? String(error));
    toast.error(message, { id: message });
}

function Root(props: Parameters<typeof ScopedRoot>[0]) {
    return (
        <ScopedRoot
            {...props}
            key={JSON.stringify(props.runtime.scope ?? null)}
        />
    );
}

function ModelSwitcher() {
    const { runtime, selectedConfigId, setSelectedConfigId } =
        useAssistantContext();
    const { t } = useI18n();
    const [open, setOpen] = useState(false);

    if (runtime.configs.length === 0) {
        return null;
    }

    const currentConfig = runtime.configs.find(
        (config) => config.id === selectedConfigId,
    );
    const label = currentConfig?.name ?? t("switchModel");

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    title={label}
                    className="inline-flex h-8 max-w-full cursor-pointer items-center gap-1 rounded-full px-2 text-xs text-foreground/70 hover:bg-muted hover:text-foreground"
                >
                    <span className="truncate">{label}</span>
                    <i className="icon-[mdi--unfold-more-horizontal] size-3.5 flex-shrink-0 opacity-70"></i>
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-1" align="start" side="top">
                <div className="max-h-72 overflow-y-auto">
                    {runtime.configs.map((config) => (
                        <button
                            type="button"
                            key={config.id}
                            onClick={() => {
                                setSelectedConfigId(config.id);
                                setOpen(false);
                            }}
                            className={`group flex w-full items-center gap-2 rounded-sm px-2 py-1 text-sm hover:bg-accent ${
                                config.id === selectedConfigId
                                    ? "bg-accent"
                                    : ""
                            }`}
                        >
                            <span className="min-w-0 flex-1 truncate text-left">
                                {config.name}
                            </span>
                            {config.id === selectedConfigId && (
                                <i className="icon-[mdi--check] size-4"></i>
                            )}
                        </button>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}

const Actions = memo(function Actions() {
    const { conversations, loading, ready, currentChatId, setCurrentChatId } =
        useAssistantContext();
    const { locale, t } = useI18n();
    const [isChatMenuOpen, setIsChatMenuOpen] = useState(false);
    const chats = useStore(conversations.index, (state) => state.entries);
    const groups = isChatMenuOpen ? groupConversations(chats) : undefined;
    const today = new Date();
    const stateIcons = {
        idle: ["", ""],
        running: ["icon-[mdi--loading] size-4 animate-spin", t("chatRunning")],
        attention: ["size-2 rounded-full bg-yellow-500", t("chatAttention")],
        completed: ["size-2 rounded-full bg-green-500", t("chatCompleted")],
        failed: ["size-2 rounded-full bg-red-500", t("chatFailed")],
    };
    const renderChat = (chat: (typeof chats)[number]) => {
        const title = chat.isBranch
            ? t("branchChatTitle").replace(
                  "{{title}}",
                  chat.title || t("newChat"),
              )
            : chat.title || t("newChat");
        const [icon, label] = stateIcons[chatIndicator(chat)];
        return (
            <div
                key={chat.id}
                className={`group flex items-center gap-2 rounded-sm px-2 py-1 text-sm hover:bg-accent ${
                    currentChatId === chat.id ? "bg-accent" : ""
                }`}
            >
                {currentChatId === chat.id && (
                    <i
                        aria-hidden="true"
                        className="icon-[mdi--check] size-4 shrink-0"
                    ></i>
                )}
                <button
                    type="button"
                    aria-current={
                        currentChatId === chat.id ? "true" : undefined
                    }
                    onClick={() => {
                        setCurrentChatId(chat.id);
                        setIsChatMenuOpen(false);
                    }}
                    disabled={loading}
                    className="min-w-0 flex-1 flex items-center gap-2 text-left !outline-none"
                >
                    {icon && (
                        <span
                            role="img"
                            aria-label={label}
                            title={label}
                            className={`shrink-0 ${icon}`}
                        />
                    )}
                    <span className="truncate">{title}</span>
                </button>
                <button
                    type="button"
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        void conversations.remove(chat.id).catch(showError);
                    }}
                    className="rounded-sm p-1 opacity-60 hover:opacity-100 hover:bg-accent text-foreground/80 flex justify-center items-center"
                    disabled={loading}
                    aria-label={t("deleteChat")}
                >
                    <i className="icon-[mdi--close] size-4"></i>
                </button>
            </div>
        );
    };
    return (
        <div className="flex items-center">
            <Button
                variant="ghost"
                disabled={loading || !ready}
                aria-label={t("newChat")}
                onClick={() => setCurrentChatId(undefined)}
            >
                <i className="icon-[mdi--comment-add-outline] size-5"></i>
            </Button>
            <Popover open={isChatMenuOpen} onOpenChange={setIsChatMenuOpen}>
                <PopoverTrigger asChild>
                    <Button
                        variant="ghost"
                        disabled={loading || !ready}
                        aria-label={t("switchChat")}
                        className="border-none shadow-none !text-foreground px-2"
                    >
                        <i className="icon-[mdi--menu] size-5"></i>
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56 p-1" align="end">
                    <div className="max-h-72 overflow-y-auto">
                        {chats.length === 0 && (
                            <div className="px-2 py-3 text-sm opacity-70 text-center">
                                {t("noChats")}
                            </div>
                        )}
                        {groups &&
                            Array.from(groups, ([day, group]) => {
                                const label = conversationDateLabel(
                                    group.date,
                                    today,
                                    locale,
                                    t,
                                );
                                return (
                                    <section
                                        key={day ?? "unknown"}
                                        aria-label={label}
                                    >
                                        <div className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                                            {label}
                                        </div>
                                        {group.entries.map(renderChat)}
                                    </section>
                                );
                            })}
                    </div>
                </PopoverContent>
            </Popover>
        </div>
    );
});

function Title() {
    const { runtime, scrollToTopRef } = useAssistantContext();
    const { t } = useI18n();
    const title = runtime.title ?? t("appTitle");
    return (
        <button
            type="button"
            aria-label={`${title} · ${t("flowScrollTop")}`}
            className="inline-flex min-h-6 items-center rounded px-3 focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => scrollToTopRef.current?.()}
        >
            {title}
        </button>
    );
}

function Content({ hideHeader }: { hideHeader?: boolean } = {}) {
    const {
        approval,
        send,
        conversations,
        loading,
        ready,
        currentChatId,
        visible,
        scrollToTopRef,
        runtime,
        branchFromReply,
    } = useAssistantContext();
    const { t } = useI18n();
    const handleBranch = useCallback(
        (message: Message) => {
            if (branchFromReply(message)) toast.success(t("flowBranched"));
        },
        [branchFromReply, t],
    );
    const currentChat = useStore(conversations.activeStore(currentChatId));
    useEffect(() => {
        const reportFailure = () => toast.error(t("fileDownloadFailed"));
        window.addEventListener("chaty:file-save-failed", reportFailure);
        return () =>
            window.removeEventListener("chaty:file-save-failed", reportFailure);
    }, [t]);
    const checkpoints = currentChat?.fileCheckpoints;
    const saveFile = useCallback(
        (messageId: string | undefined, path: string) => {
            const file = fileFromReply(checkpoints, messageId, path);
            if (!file) {
                toast.error(t("fileDownloadMissing"));
                return;
            }
            if (runtime.saveFile) {
                void runtime
                    .saveFile(file)
                    .catch(() => toast.error(t("fileDownloadFailed")));
                return;
            }
            try {
                downloadFile(file);
            } catch {
                toast.error(t("fileDownloadFailed"));
            }
        },
        [checkpoints, runtime.saveFile, t],
    );
    const isPending = Boolean(currentChat?.pending);
    const hasMessages = Boolean(currentChat?.history.length);
    const hasPresets = Boolean(runtime.presetPrompts?.length);
    const fadeAtPresets = hasMessages && hasPresets;
    const transcriptSpacing = fadeAtPresets
        ? "-mb-[calc(var(--chaty-preset-height)+var(--chaty-composer-top))] pb-(--chaty-preset-height)"
        : hasMessages
          ? "pb-12"
          : "pb-2";
    const undo = useCallback(
        async (receipt: ChangeReceipt) => {
            try {
                if (receipt.undo === "agent") {
                    sendRef.current({
                        text: `Undo change ${receipt.proposal.id}: ${receipt.proposal.title}`,
                        assets: [],
                    });
                    return;
                }
                const result = await runtime.undoChange?.(receipt.proposal.id);
                if (result?.status !== "undone") {
                    if (result) toast.error(result.status);
                    return;
                }
                conversations.get(currentChatId)?.update((chat) => ({
                    ...chat,
                    history: chat.history.map((entry) => {
                        if (entry.role !== "tool") return entry;
                        const previous = changeReceiptFrom(
                            entry.formatted.returns,
                        );
                        if (previous?.proposal.id !== receipt.proposal.id)
                            return entry;
                        const returns =
                            previous === entry.formatted.returns
                                ? result
                                : {
                                      ...(entry.formatted.returns as object),
                                      change: result,
                                  };
                        return {
                            ...entry,
                            formatted: {
                                ...entry.formatted,
                                returns,
                            },
                        };
                    }),
                }));
            } catch (error) {
                toast.error(
                    error instanceof Error ? error.message : String(error),
                );
            }
        },
        [runtime.undoChange, currentChatId, conversations],
    );
    const {
        containerRef,
        contentRef,
        onScroll,
        scrollToTop,
        scrollToBottom,
        returnToReading,
        showReturn,
    } = useTranscriptPosition(conversations, currentChat, visible && !loading);
    useLayoutEffect(() => {
        scrollToTopRef.current = scrollToTop;
        return () => {
            if (scrollToTopRef.current === scrollToTop)
                scrollToTopRef.current = undefined;
        };
    }, [scrollToTop, scrollToTopRef]);
    const sendRef = useRef(send);
    sendRef.current = send;

    useLayoutEffect(() => {
        if (!currentChat?.history.length) return;
        let nextFrame: number | undefined;
        const frame = requestAnimationFrame(() => {
            nextFrame = requestAnimationFrame(() =>
                recordStreamTiming(
                    "paint",
                    (() => {
                        const message = currentChat.history.findLast(
                            (item) => item.role === "assistant",
                        );
                        return message?.role === "assistant"
                            ? (message.formatted.answer?.length ?? 0) +
                                  (message.formatted.thought?.length ?? 0)
                            : 0;
                    })(),
                    { source: currentChat.history },
                ),
            );
        });
        return () => {
            cancelAnimationFrame(frame);
            if (nextFrame !== undefined) cancelAnimationFrame(nextFrame);
        };
    }, [currentChat?.history]);

    return (
        <div className="chaty-root isolate w-full h-full min-h-0 flex-1 flex flex-col overflow-hidden relative bg-background text-foreground [--chaty-composer-top:0.75rem] [--chaty-preset-height:2rem]">
            {!hideHeader && (
                <header className="relative z-10 shrink-0 flex justify-center items-center py-2 h-12 bg-background">
                    <Title />
                    <div className="absolute right-2">
                        <Actions />
                    </div>
                </header>
            )}
            <div
                ref={containerRef}
                onScroll={onScroll}
                inert={loading || !ready}
                className={`w-full flex-1 flex flex-col gap-4 overflow-y-auto overscroll-y-contain scroll-auto [overflow-anchor:none] px-2 pt-2 min-h-0 text-sm ${transcriptSpacing}`}
            >
                <div
                    ref={contentRef}
                    className="flex min-w-0 shrink-0 flex-col gap-4 min-h-full"
                >
                    {currentChat ? (
                        <ConversationTurns
                            history={currentChat.history}
                            saveFile={saveFile}
                            approval={approval}
                            onBranch={handleBranch}
                            undo={undo}
                            undoDisabled={isPending}
                            contextEvents={
                                currentChat.contextEvents ??
                                (currentChat.contextState
                                    ? [
                                          {
                                              id: `legacy-${currentChat.contextState.coveredThroughId}`,
                                              anchorId:
                                                  currentChat.contextState
                                                      .coveredThroughId,
                                              summary:
                                                  currentChat.contextState
                                                      .summary,
                                          },
                                      ]
                                    : [])
                            }
                            pendingContextEvent={
                                currentChat.pendingContextEvent
                            }
                            pending={isPending && !currentChat.awaitingResponse}
                            activeTool={currentChat.activeTool}
                            activity={currentChat.activity}
                            tools={runtime.tools}
                            startedAt={currentChat.turnStartedAt}
                            contextStatus={currentChat.contextStatus}
                        />
                    ) : (
                        <div className="w-full h-full flex flex-col gap-4 justify-center items-center">
                            <i className="icon-[mdi--shimmer-outline] size-12 text-lg bg-gradient-to-tr from-cyan-400 via-blue-500 to-purple-600"></i>
                            {runtime.emptyStateSlogan ?? t("emptyState")}
                        </div>
                    )}
                </div>
            </div>
            <div className="pointer-events-none relative z-10 h-0 shrink-0">
                {hasMessages && !fadeAtPresets && (
                    <div
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-12 bg-linear-to-b from-transparent via-background/65 to-background"
                    />
                )}
                {showReturn && (
                    <button
                        type="button"
                        aria-label={t("flowReadingPosition")}
                        title={t("flowReadingPosition")}
                        className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 grid size-9 place-items-center rounded-full border bg-background shadow"
                        onClick={returnToReading}
                    >
                        <i
                            aria-hidden="true"
                            className="icon-[mdi--arrow-down] size-5 text-foreground"
                        />
                    </button>
                )}
            </div>
            {loading ? (
                <output className="p-3 text-sm">{t("chatLoading")}</output>
            ) : ready && currentChat ? (
                <>
                    <Composer fadeAtPresets={fadeAtPresets} />
                    <button
                        type="button"
                        aria-label={t("flowScrollBottom")}
                        className="h-3 w-full shrink-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        onClick={scrollToBottom}
                    />
                </>
            ) : null}
        </div>
    );
}

const Composer = memo(function Composer({
    fadeAtPresets,
}: {
    fadeAtPresets: boolean;
}) {
    const {
        runtime,
        conversations,
        input,
        setInput,
        send,
        currentChatId,
        abortCurrentChat,
        canSend,
    } = useAssistantContext();
    const { t } = useI18n();
    const selectedChat = useStore(conversations.activeStore(currentChatId));
    const isPending = !!selectedChat?.pending;
    const awaitingResponse = !!selectedChat?.awaitingResponse;
    const sendRef = useRef(send);
    sendRef.current = send;
    const composingRef = useRef(false);
    const suppressEnterRef = useRef(false);
    const suppressEnterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
        null,
    );
    const armSuppressEnter = useCallback(() => {
        suppressEnterRef.current = true;
        if (suppressEnterTimerRef.current !== null) {
            clearTimeout(suppressEnterTimerRef.current);
        }
        suppressEnterTimerRef.current = setTimeout(() => {
            suppressEnterRef.current = false;
            suppressEnterTimerRef.current = null;
        }, 0);
    }, []);
    useEffect(() => {
        return () => {
            if (suppressEnterTimerRef.current !== null) {
                clearTimeout(suppressEnterTimerRef.current);
            }
        };
    }, []);
    return (
        <div className="pointer-events-none relative w-full shrink-0 px-2 pt-(--chaty-composer-top) flex flex-col gap-2">
            {fadeAtPresets && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-[calc(var(--chaty-composer-top)-0.5rem)] h-[calc(var(--chaty-preset-height)+0.5rem)] bg-linear-to-b from-transparent via-background/65 to-background"
                />
            )}
            {runtime.presetPrompts?.length ? (
                <div className="pointer-events-auto relative flex h-(--chaty-preset-height) w-full items-start gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {runtime.presetPrompts.map((presetPrompt) => (
                        <button
                            key={presetPrompt.id}
                            type="button"
                            onClick={async () => {
                                if (!isPending) {
                                    const nextInput = {
                                        ...input,
                                        text: presetPrompt.prompt,
                                    };
                                    setInput(() => nextInput);
                                    sendRef.current(nextInput);
                                }
                            }}
                            className="rounded-full border shadow py-1 px-2 text-xs whitespace-nowrap hover:bg-muted cursor-pointer bg-background flex-shrink-0"
                        >
                            {presetPrompt.label}
                        </button>
                    ))}
                </div>
            ) : null}
            <div className="pointer-events-auto rounded-2xl w-full border shadow p-1 flex flex-col gap-2 bg-background">
                {!!input.references?.length && (
                    <div className="flex gap-2 px-2 overflow-x-auto">
                        {input.references.map((ref) => (
                            <span
                                key={JSON.stringify([ref.type, ref.id])}
                                className="flex shrink-0 gap-2 items-center rounded bg-muted px-2 py-1 text-xs"
                            >
                                <i className="icon-[mdi--link-variant] size-4" />
                                {ref.label}
                                <button
                                    type="button"
                                    disabled={isPending}
                                    aria-label={`× ${ref.label}`}
                                    onClick={() =>
                                        setInput((value) => ({
                                            ...value,
                                            references:
                                                value.references?.filter(
                                                    (item) =>
                                                        item.id !== ref.id ||
                                                        item.type !== ref.type,
                                                ),
                                        }))
                                    }
                                >
                                    ×
                                </button>
                            </span>
                        ))}
                    </div>
                )}
                {input.assets.length > 0 && (
                    <div className="flex gap-2 px-2 overflow-x-auto scrollbar-hidden">
                        {input.assets.map((file, index) => (
                            <div
                                key={`${file.name}-${index}`}
                                className="flex-shrink-0 bg-muted rounded p-2 text-xs flex items-center gap-2"
                            >
                                <i className="icon-[mdi--file-outline] size-4"></i>
                                <span className="max-w-24 truncate">
                                    {file.name}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setInput((value) => ({
                                            ...value,
                                            assets: value.assets.filter(
                                                (_, itemIndex) =>
                                                    itemIndex !== index,
                                            ),
                                        }))
                                    }
                                    disabled={isPending}
                                    className="hover:bg-accent rounded p-0.5"
                                >
                                    <i className="icon-[mdi--close] size-3"></i>
                                </button>
                            </div>
                        ))}
                    </div>
                )}
                <textarea
                    aria-busy={isPending}
                    disabled={isPending}
                    value={input.text}
                    onChange={(event) => {
                        setInput((value) => ({
                            ...value,
                            text: event.target.value,
                        }));
                    }}
                    onCompositionStart={() => {
                        composingRef.current = true;
                    }}
                    onCompositionEnd={() => {
                        composingRef.current = false;
                        armSuppressEnter();
                    }}
                    onKeyDown={(event) => {
                        const decision = decideEnter({
                            key: event.key,
                            shiftKey: event.shiftKey,
                            metaKey: event.metaKey,
                            ctrlKey: event.ctrlKey,
                            keyCode: event.nativeEvent.keyCode,
                            isComposing: event.nativeEvent.isComposing,
                            composing: composingRef.current,
                            suppressEnter: suppressEnterRef.current,
                        });
                        if (decision === "ignore") {
                            if (event.key === "Enter") {
                                armSuppressEnter();
                            }
                            return;
                        }
                        if (decision === "suppress") {
                            event.preventDefault();
                            suppressEnterRef.current = false;
                            if (suppressEnterTimerRef.current !== null) {
                                clearTimeout(suppressEnterTimerRef.current);
                                suppressEnterTimerRef.current = null;
                            }
                            return;
                        }
                        if (decision === "send") {
                            event.preventDefault();
                            if (canSend) {
                                send();
                            }
                        }
                    }}
                    className="w-full h-10 p-2 resize-none !outline-none text-sm bg-transparent"
                />
                <div className="flex justify-between items-center gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                        <Button
                            variant="ghost"
                            disabled={isPending}
                            className="size-8 shrink-0 rounded-full p-0"
                            onClick={async () => {
                                if (input.assets.length >= 3) {
                                    toast.error(t("uploadLimit"));
                                    return;
                                }
                                const files = await showFilePicker({
                                    multiple: true,
                                });
                                const remaining = 3 - input.assets.length;
                                setInput((value) => ({
                                    ...value,
                                    assets: [
                                        ...value.assets,
                                        ...files.slice(0, remaining),
                                    ],
                                }));
                            }}
                        >
                            <i className="icon-[mdi--plus] size-5"></i>
                        </Button>
                        <fieldset
                            disabled={isPending}
                            className="min-w-0 max-w-40"
                        >
                            <ModelSwitcher />
                        </fieldset>
                    </div>
                    <Button
                        variant="ghost"
                        className={`size-8 shrink-0 rounded-full p-0 bg-foreground/10 ${isPending ? "" : "hover:bg-foreground/40"}`}
                        disabled={!isPending && !canSend}
                        onClick={isPending ? abortCurrentChat : () => send()}
                        aria-busy={isPending ? awaitingResponse : undefined}
                        aria-label={t(
                            isPending ? "stopResponse" : "sendMessage",
                        )}
                    >
                        <i
                            aria-hidden="true"
                            className={
                                !isPending
                                    ? "icon-[mdi--send] size-4"
                                    : awaitingResponse
                                      ? "icon-[mdi--loading] size-4 animate-spin"
                                      : "icon-[mdi--stop] size-4"
                            }
                        />
                    </Button>
                </div>
            </div>
        </div>
    );
});

const MainAssistant = {
    Root,
    Content,
    Actions,
    Title,
};

export default MainAssistant;
