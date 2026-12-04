import type {
    ChangeReceipt,
    ContextPolicy,
    History,
    ProviderRequestChunk,
    ReferenceResolver,
    ToolAuthorizationRequest,
} from "../assistant";
import type {
    AIChatConfig,
    AIChatLocale,
    AIChatPresetPrompt,
    AIChatTheme,
    ReferenceDelivery,
    ReferenceDeliverySubscriber,
    ReferenceDraft,
    RuntimeConfig,
} from "./runtime";

export type {
    AIChatConfig,
    AIChatPresetPrompt,
} from "./runtime";

export type AIChatToolDefinition = {
    /** Plain user-facing name; omitted from model tool definitions. */
    label?: string;
    requiresAuthorization?: boolean;
    codeWithoutBatch?: boolean;
    requiresForeground?: boolean;
    exposure?: { native: boolean; code: boolean };
    effect?: "read" | "write" | "ui";
    endsTurn?: boolean;
    name: string;
    describe: string;
    argJsonSchema?: Record<string, unknown>;
    returnJsonSchema: Record<string, unknown>;
};

export type AIChatSkillDefinition = {
    id: string;
    name: string;
    description: string;
    content?: string;
};

export const AGENT_BRIDGE_VERSION = 4;

export type ZenOperation =
    | "getZenStart"
    | "getZenContext"
    | "listZenPosts"
    | "mutateZenPosts"
    | "resolveZenStepContext"
    | "close";

export type AIChatInitPayload = {
    surface?: "chaty" | "zen";
    zen?: {
        userId: string;
        bookId: string;
        scheduledTime?: string;
        personalityPrompt?: string;
        directorMode: "ai" | "local";
        style?: string | null;
    };
    /** 聊天记录隔离域。宿主应为不同账号/账本提供不同值。 */
    scope?: string;
    bridgeVersion?: number;
    toolMode?: RuntimeConfig["toolMode"];
    directTools?: RuntimeConfig["directTools"];
    referenceSupport?: boolean;
    changeSupport?: boolean;
    toolAuthorizationSupport?: boolean;
    extraPromptSupport?: boolean;
    clipboardSupport?: boolean;
    saveFileSupport?: boolean;
    writeBatchSupport?: boolean;
    referenceDraft?: ReferenceDraft;
    configs: AIChatConfig[];
    defaultConfigId?: string;
    systemPrompt: string;
    presetPrompts: AIChatPresetPrompt[];
    tools: AIChatToolDefinition[];
    skills: AIChatSkillDefinition[];
    locale?: AIChatLocale;
    theme?: AIChatTheme;
    /** 顶部展示的标题名称。不传时使用 chaty 内置的默认标题。 */
    title?: string;
    /** 首页空界面时的标语。不传时使用 chaty 内置的默认标语。 */
    emptyStateSlogan?: string;
};

export type HostRequestHandle = {
    cancel: () => void;
};

export type HostBridge = {
    copyText?: RuntimeConfig["copyText"];
    saveFile?: RuntimeConfig["saveFile"];
    zen?: <T>(
        operation: ZenOperation,
        params?: unknown,
        signal?: AbortSignal,
    ) => Promise<T>;
    closeZen?: () => void;
    getExtraPrompt?: () => Promise<string | undefined>;
    getInit?: () => AIChatInitPayload | Promise<AIChatInitPayload>;
    getContextPolicy?: (
        configId?: string,
    ) => ContextPolicy | Promise<ContextPolicy>;
    requestAI: (args: {
        requestId: string;
        configId?: string;
        purpose?: "response" | "summary";
        maxTokens?: number;
        history: History;
        /**
         * 本轮可用的全部工具（app 内置 + host 注入），已序列化为 JSON Schema。
         * host 据此构造底层 API 的原生 `tools` 字段，并在响应里返回原生 tool_calls
         * （通过 onChunk 的 chunk.toolCalls 回传）。
         */
        tools: AIChatToolDefinition[];
        onChunk: (chunk: ProviderRequestChunk) => void;
        onDone: () => void;
        onError: (error: unknown) => void;
    }) => HostRequestHandle | Promise<HostRequestHandle>;
    callTool: (args: {
        callId: string;
        name: string;
        params: unknown;
        history: History;
        surface?: "native" | "code";
        batchId?: string;
        signal?: AbortSignal;
    }) => Promise<unknown>;
    toolAuthorization?: (
        action: ToolAuthorizationAction,
        signal?: AbortSignal,
    ) => Promise<unknown>;
    resolveReferences?: ReferenceResolver;
    saveReferenceDraft?: (draft: ReferenceDraft) => void;
    subscribeReferenceDeliveries?: ReferenceDeliverySubscriber;
    changeControl?: (
        decision: ChangeControl,
        signal?: AbortSignal,
    ) => Promise<ChangeReceipt>;
    endBatch?: (batchId: string) => void;
    loadSkill?: (args: { id: string }) => Promise<AIChatSkillDefinition>;
};

/**
 * 统一的 native (Android / iOS) bridge 协议。
 *
 * 为了兼容 WKWebView 的单向异步 `postMessage`，Android 和 iOS 都统一走
 * async callback 协议。即使 Android 能同步返回字符串，也只把同步能力作为内部
 * 实现细节，不暴露给上层。
 */
export type ChangeControl =
    | {
          operation: "decide";
          changeId: string;
          approved: boolean;
          remember?: boolean;
      }
    | { operation: "undo"; changeId: string };

export type ToolAuthorizationAction =
    | { operation: "prepare"; name: string; params: unknown }
    | {
          operation: "decide";
          authorizationId: string;
          approved: boolean;
          remember: boolean;
      };

export type ToolAuthorizationProposal = {
    kind: "toolAuthorization";
    request: ToolAuthorizationRequest;
};

export type NativeBridgeMessage =
    | { id: string; type: "getInit" | "getExtraPrompt" }
    | { id: string; type: "copyText"; payload: { text: string } }
    | {
          id: string;
          type: "saveFile";
          payload: { filename: string; mime: string; base64: string };
      }
    | {
          id: string;
          type: "zen";
          payload: {
              operation: ZenOperation;
              params?: unknown;
              callId: string;
          };
      }
    | {
          id: string;
          type: "changeControl";
          payload: ChangeControl & { callId: string };
      }
    | {
          id: string;
          type: "toolAuthorization";
          payload: ToolAuthorizationAction & { callId: string };
      }
    | { id: string; type: "referencesReady" }
    | {
          id: string;
          type: "saveReferenceDraft";
          payload: ReferenceDraft;
      }
    | {
          id: string;
          type: "referencesConsumed";
          payload: { deliveryId: string };
      }
    | {
          id: string;
          type: "requestAI";
          payload: {
              requestId: string;
              configId?: string;
              purpose?: "response" | "summary";
              maxTokens?: number;
              history: unknown[];
              tools: AIChatToolDefinition[];
          };
      }
    | {
          id: string;
          type: "cancelRequest";
          payload: { requestId: string };
      }
    | { id: string; type: "cancelTool"; payload: { callId: string } }
    | { id: string; type: "endBatch"; payload: { batchId: string } }
    | {
          id: string;
          type: "callTool";
          payload: {
              callId: string;
              name: string;
              params: unknown;
              history: History;
              surface?: "native" | "code";
              batchId?: string;
          };
      };

/**
 * 注册在 `window.__AIChatNativeCallbacks` 上、由 native 侧通过
 * `evaluateJavaScript` / `evaluateJavascript` 回调的处理函数集合。
 */
export type NativeCallback = {
    appendChunk?: (base64: string) => void;
    resolveChunks?: () => void;
    resolve?: (value: unknown) => void;
    reject?: (error: unknown) => void;
    onChunk?: (chunk: ProviderRequestChunk) => void;
    onDone?: () => void;
    onError?: (error: unknown) => void;
};

/** Android WebView 通过 `addJavascriptInterface` 暴露的 bridge。 */
export type AndroidNativeBridge = {
    postMessage(messageJson: string): void;
};

/** iOS WKWebView 通过 `messageHandlers` 暴露的 bridge。 */
export type IosNativeBridge = {
    postMessage(message: NativeBridgeMessage): void;
};

declare global {
    interface Window {
        AIChatHost?: HostBridge;
        __AIChatDeliverReferences?: (delivery: ReferenceDelivery) => void;
        __AIChatNativeCallbacks?: Record<string, NativeCallback>;
        CentAiChatNative?: AndroidNativeBridge;
        webkit?: {
            messageHandlers?: {
                CentAiChatNative?: IosNativeBridge;
            };
        };
    }
}
