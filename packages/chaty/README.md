# chaty

Standalone AI chat frontend. The app owns the chat UI, assistant core,
conversation persistence, native `listSkills` / `loadSkill` tools, and the
sandboxed `codemode` tool.

The host owns model credentials, real API requests, injected tools, and injected
skills.

## Long conversations

Chaty keeps the complete original history for display, attachments and tool
execution. Before **every** model call it builds a separate bounded projection:
earlier conversation summary + recent complete turns + the current request.
This also applies to custom `Provider` implementations used with `createSession`.

- Tool observations default to 12,000 serialized characters. Oversized results
  return valid JSON with `truncated`, execution status, a preview and a stable
  reference. This is a display limit, not an execution failure. `conversation.search({ mode: "read", ... })`
  reads original `raw`, `returns`, `errors`, `params` or assistant `tools` fields
  in pages (4,000 characters by default, maximum 8,000). Original records stay
  available until the conversation is deleted. Code-mode internal RPC results
  are not subject to this observation limit.
- The default context capacity is 131,072 tokens, less the effective output
  allowance (default 8,192) and a 2,048-token safety margin. Mixed-language token
  counts are estimates, including schemas and arguments, not provider tokenizer
  counts. Set `AIConfig.contextWindow` to the actual model capacity. Custom
  providers can implement `getContextPolicy(configId)`; callers may override
  defaults with `createSession({ contextPolicy })`.
- At 80% of the input budget, Chaty summarizes older records with the current
  model, no tools, targeting 55%. It prefers keeping three completed user turns
  plus the current turn, reducing retention when necessary. Long current turns
  can compact earlier completed batches while keeping the latest two. Retained
  arguments and Gemini signatures are never rewritten. Original attachment
  numbering remains stable.
- Persist `TurnResult.contextState` with the chat and pass it back to the next
  `createSession`. It contains a versioned summary, source boundary, digest and
  compaction count. Missing or stale checkpoints are rebuilt from original
  records. `contextMetrics` reports estimated input, budget, compactions and
  summary duration without recording message contents.
- `contextStatus` is `compacting`, `ready` or `deferred`. Failed, timed-out or
  truncated summaries never replace the previous checkpoint. If the original
  context still fits, generation continues; otherwise Chaty stops with a
  recoverable error. Network, rate-limit and server failures get up to five
  retries per request. Context-limit errors can temporarily lower the effective
  window and use the same compaction flow. Output-length truncation can
  temporarily increase the output allowance, then retry a smaller step if
  needed. An incomplete batch never runs; tool rounds and protocol recovery
  have no fixed count limit and remain cancellable. Recovery notices and
  cancellation are transient. Completed compactions are shown in the timeline
  at their original message/tool boundary.

Native bridges accept optional `purpose` and `maxTokens` request fields. Summary
requests have `purpose: "summary"` and an empty `tools` list; hosts must honor that
list. Existing hosts remain compatible using the conservative default budget.
Zen can keep the checkpoint in session state without changing its saved posts.
External WebMCP agents manage their own conversation context.

Design references: [OpenAI session memory](https://developers.openai.com/cookbook/examples/agents_sdk/session_memory),
[Anthropic context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents),
[LangChain context management](https://www.langchain.com/blog/context-management-for-deepagents),
and [Manus context engineering](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus).

## Tool calling

Tool calling uses the **native function/tool-calling protocol**, not a custom
text format. On each turn the app serializes native-exposed tools (app-native +
host-injected) to JSON Schema and passes them to `requestAI` via `tools`. The
host forwards these as the underlying model API's native `tools` field, and
returns the model's tool calls back through `onChunk` as `chunk.toolCalls`
(with `chunk.finishReason === "tool_calls"`). The app then executes each call —
app-native tools run locally, injected tools go back to the host via `callTool`
— and feeds bounded results into the next model request. Conversation titles
come from the first user message; streamed prose is not parsed as an XML protocol.

```ts
type ProviderToolCall = { id: string; name: string; params: unknown };

type ProviderRequestChunk = {
  thought?: string;
  answer: string;
  // Populated only once the stream resolves tool calls (typically a final chunk).
  toolCalls?: ProviderToolCall[];
  finishReason?: "stop" | "tool_calls" | "length" | string;
};
```

## Tool names and presentation

`name` is the stable identifier used for tool calls. `describe` explains the
capability to the model. Optional `label` is a single plain-text name for users;
Chaty displays it unchanged in every UI language, falling back to `name` when
it is missing or whitespace-only. Labels are not sent in model tool definitions.

Direct registration:

```ts
const aggregate = createTool({
  name: "aggregate",
  label: "统计账单",
  describe: "Summarize transactions by month or category.",
  argSchema: z.object({ groupBy: z.enum(["month", "category"]) }),
  returnSchema: z.unknown(),
  handler: async (params) => summarizeTransactions(params),
});
```

Web and native hosts use the same metadata in `getInit().tools`:

```ts
{
  name: "aggregate",
  label: "统计账单",
  describe: "Summarize transactions by month or category.",
  argJsonSchema: {
    type: "object",
    properties: { groupBy: { type: "string", enum: ["month", "category"] } },
    required: ["groupBy"],
  },
  returnJsonSchema: {},
}
```

The host supplies capability metadata, schemas and execution. Chaty owns phase
translations, generic tool icons, layout and transitions. Registration accepts no
locale dictionaries, icon classes or parameter-summary callbacks. Tool parameters
and results remain available in the expanded details. Existing hosts may omit
`label`; the bridge version and conversation storage format are unchanged.

## Run

```bash
corepack pnpm install
corepack pnpm run dev
```

- App entry: `http://localhost:2271/`
- Debug host entry (Web / iframe): `http://localhost:2271/test.html`
- Debug host entry (Native bridge): `http://localhost:2271/native-test.html`
  (append `?bridge=ios` to simulate iOS WKWebView instead of Android WebView)

`test.html` embeds the app in an iframe and injects:

- A virtual streaming provider that returns `这是测试输出：` plus the latest user
  input.
- Test tools: `echo`, `sumNumbers`, `getDebugContext`.
- Test skills: `test-skill`, `lazy-test-skill`.

`native-test.html` mounts the app directly (no iframe) and mocks an Android /
iOS native bridge through the same protocol real native hosts use.

## Host Bridge

The app consumes a single standard `HostBridge`. Platform differences are
isolated in the host adapter layer (`src/chaty/host.ts` +
`src/chaty/native-host.ts`); the chat core, assistant core, tool execution,
and UI never see them.

The bridge is discovered in this order — the first match wins:

```ts
window.AIChatHost                    // 1. Web: same-window injection
  ?? getSameOriginParentHost()       // 2. iframe: same-origin window.parent.AIChatHost
  ?? getAndroidNativeHost()          // 3. Android WebView: window.CentAiChatNative
  ?? getIosNativeHost();             // 4. iOS WKWebView: window.webkit.messageHandlers.CentAiChatNative
```

Adding a new JS bridge backend means adding one more adapter to the chain — no
changes to the assistant core.

### 1–2. Web / iframe injection

The app reads a same-origin host bridge from `window.AIChatHost`, or from
`window.parent.AIChatHost` when embedded in an iframe.

```ts
type AIChatInitPayload = {
  // Opaque persistence scope. Exact matches share history.
  // Omit it to use chaty's separate default scope.
  scope?: string;
  configs: Array<{ id: string; name: string }>;
  // Defaults to the first config when omitted.
  defaultConfigId?: string;
  systemPrompt: string;
  presetPrompts: Array<{ id: string; label: string; prompt: string }>;
  tools: Array<{
    name: string;
    describe: string;
    argJsonSchema?: Record<string, unknown>;
    returnJsonSchema: Record<string, unknown>;
  }>;
  skills: Array<{
    id: string;
    name: string;
    description: string;
    content?: string;
  }>;
  locale?: "zh" | "en";
  theme?: "light" | "dark" | "system";
};

type HostBridge = {
  getInit?: () => AIChatInitPayload | Promise<AIChatInitPayload>;
  copyText?: (text: string) => void | Promise<void>;
  requestAI(args: {
    requestId: string;
    configId?: string;
    history: History;
    // Every tool available this turn (app-native + injected), serialized to
    // JSON Schema. Forward these as the model API's native `tools` field.
    tools: Array<{
      name: string;
      describe: string;
      argJsonSchema?: Record<string, unknown>;
      returnJsonSchema: Record<string, unknown>;
    }>;
    // Stream text via onChunk({ answer }). To call tools, emit a chunk with
    // toolCalls: onChunk({ answer: "", toolCalls, finishReason: "tool_calls" }).
    onChunk: (chunk: ProviderRequestChunk) => void;
    onDone: () => void;
    onError: (error: unknown) => void;
  }): { cancel: () => void } | Promise<{ cancel: () => void }>;
  callTool(args: {
    callId: string;
    name: string;
    params: unknown;
    history: History;
  }): Promise<unknown>;
  loadSkill?(args: { id: string }): Promise<{
    id: string;
    name: string;
    description: string;
    content?: string;
  }>;
};
```

### 3–4. Native injection (Android / iOS)

Native hosts do **not** implement `HostBridge` directly. Instead they expose a
thin message channel and the app's native adapter wraps it into a standard
`HostBridge`. This keeps a single protocol across platforms and matches the
one-way async `postMessage` constraint of WKWebView (so Android and iOS share
the same async callback protocol — Android's ability to return synchronously is
treated as an internal detail only).

**JS → Native messages** (the app sends these):

```ts
type NativeBridgeMessage =
  | { id: string; type: "getInit" }
  | { id: string; type: "copyText"; payload: { text: string } }
  | { id: string; type: "requestAI";
      payload: { requestId: string; configId?: string; history: History;
                 tools: AIChatToolDefinition[] } }
  | { id: string; type: "cancelRequest";
      payload: { requestId: string } }
  | { id: string; type: "callTool";
      payload: { callId: string; name: string; params: unknown; history: History } };
```

Native hosts advertise `clipboardSupport: true` in `getInit` when they
handle `copyText`. Write the supplied text to the system clipboard and
invoke the request's `resolve` or `reject` callback.

**Native → JS callbacks** (native invokes these via `evaluateJavascript` /
`evaluateJavaScript`). The app registers a callback object per message `id` on
`window.__AIChatNativeCallbacks`:

```js
window.__AIChatNativeCallbacks[id].resolve(payload)      // getInit / callTool result
window.__AIChatNativeCallbacks[id].reject({ message })   // getInit / callTool error
window.__AIChatNativeCallbacks[id].onChunk({ answer })   // requestAI streaming text chunk
window.__AIChatNativeCallbacks[id].onChunk({ answer: "", toolCalls, finishReason: "tool_calls" }) // requestAI tool call
window.__AIChatNativeCallbacks[id].onDone()              // requestAI finished
window.__AIChatNativeCallbacks[id].onError({ message })  // requestAI failed
```

Lifecycle per message type:

- `getInit` → native replies once with `resolve(AIChatInitPayload)`.
- `requestAI` → native streams `onChunk(...)` zero or more times (text via
  `{ answer }`, or a tool call via `{ answer, toolCalls, finishReason: "tool_calls" }`),
  then exactly one of `onDone()` / `onError(...)`. A later `cancelRequest` (same
  `requestId`) means the app stopped listening; native should stop streaming.
- `callTool` → native replies once with `resolve(result)` or `reject({ message })`.
- `cancelRequest` → fire-and-forget; no callback expected.

#### Android WebView

Expose a JavaScript interface named `CentAiChatNative` whose `postMessage`
receives a **JSON string**:

```kotlin
// Inject before the page scripts run.
webView.addJavascriptInterface(object {
    @JavascriptInterface
    fun postMessage(messageJson: String) {
        val message = JSONObject(messageJson)
        // dispatch by message.getString("type") ...
    }
}, "CentAiChatNative")
```

Call back into the page from the UI thread:

```kotlin
val js = "window.__AIChatNativeCallbacks['$id'].onChunk(${chunkJson});"
webView.post { webView.evaluateJavascript(js, null) }
```

The app sends `window.CentAiChatNative.postMessage(JSON.stringify(message))`.
No wrapper iframe is needed — `loadUrl("http://localhost:2271/")` works directly.

#### iOS WKWebView

Register a message handler named `CentAiChatNative`. Its `postMessage` receives a
**JS object** (already decoded by WKWebView, no `JSON.parse` needed):

```swift
let controller = webView.configuration.userContentController
controller.add(self, name: "CentAiChatNative")

func userContentController(_ controller: WKUserContentController,
                           didReceive message: WKScriptMessage) {
    guard let body = message.body as? [String: Any] else { return }
    // dispatch by body["type"] ...
}
```

Call back into the page:

```swift
let js = "window.__AIChatNativeCallbacks['\(id)'].onChunk(\(chunkJson));"
webView.evaluateJavaScript(js, completionHandler: nil)
```

The app sends `window.webkit.messageHandlers.CentAiChatNative.postMessage(message)`.
Injecting only this message handler plus the callback JS is enough to complete
init, streaming responses, tool calls, and cancellation.

> Native error payloads are normalized to a JS `Error`: an object with a
> `message` field is preferred, otherwise the value is stringified.

## Debug Protocol

Without a real model, `test.html` / `native-test.html` can still exercise the
assistant core. The debug host parses `<tool>{...}</tool>` text from the latest
user message and translates it into a native `toolCalls` chunk — i.e. the mock
plays the role the model API plays in production. Send any of these in the chat
input:

```xml
<tool>{"name":"sumNumbers","params":{"values":[1,2,3]}}</tool>
```

```xml
<tool>{"name":"listSkills","params":{}}</tool>
```

```xml
<tool>{"name":"loadSkill","params":{"id":"lazy-test-skill"}}</tool>
```

```xml
<tool>{"name":"codemode","params":{"code":"async () => { return await tools.echo({ text: 'from Code Mode' }); }"}}</tool>
```

## Build

```bash
corepack pnpm run lint
corepack pnpm run build
```

## Library build and embedded hosts

Run `corepack pnpm --filter @glink25/chaty build:lib` from the Cent repository before consuming the local package. The package exports compiled ESM and declarations through `.`, `/providers`, `/host`, `/ui` and `/playground`. The private agent-core implementation and declarations are included in the library output; consumers do not install the private package.

Embedded hosts import `/styles.css` and `/prose.css` once. Both stylesheets scope their rules to `.chaty-root`, including portalled popovers. `/styles.css` includes utility classes and icons without global preflight. Hosts may bind `--chaty-background`, `--chaty-foreground`, `--chaty-muted`, `--chaty-muted-foreground` and `--chaty-border` to their theme tokens. Wrap separately rendered `MainAssistant.Actions` in `.chaty-root` as well.

Set `runtime.hostManagedTheme: true` when the embedding host owns the document theme; Chaty then does not mutate the document theme. Retain a single `MainAssistant.Root` while switching between desktop and mobile content. Supply a scope for each connection/account/workspace and unmount the root when that binding ends; unmount aborts active requests.

Set `runtime.copyText` in a direct React embed or `HostBridge.copyText` in a standalone host to route UI copy actions to the host clipboard. Resolve after writing and reject on failure. Chaty uses the browser clipboard when the callback is absent.

Set `runtime.saveFile` or `HostBridge.saveFile` if the embedding host handles file saving. It receives a `File` and resolves to `"saved"` or `"cancelled"`, or rejects on failure. Without a callback, Chaty initiates a Blob download in the browser or WebView. Native hosts that handle the bytes advertise `saveFileSupport` and respond to the optional `saveFile` bridge message.

`/playground` exposes `createCodeModeTool` and `CodeModeSkill`. The host must authorize actual RPC operations; tool exposure is not an authorization boundary. Native tools returning `{kind: "toolImage", mimeType, data}` can deliver supported Base64 images to the Provider without keeping bytes in persisted tool observations.

Inside a `MainAssistant` conversation, Playground provides asynchronous `fs.list()`, `fs.read(path, range?)`, `fs.readBytes(path)`, `fs.write(path, data)`, and `fs.remove(path)`. Writes take UTF-8 strings, Blob, ArrayBuffer, or Uint8Array. Edit text by reading, updating the string in JavaScript, and writing it back. Text ranges use zero-based UTF-16 offsets with an exclusive end. Relative paths support up to 64 current files, 5 MiB per file, and 10 MiB total. To let the user download a file, link it in the final reply, e.g. `[Download report](chatyfile:///reports/report.md)`. Chaty resolves it from that reply’s file checkpoint. Uploaded files are available inside Code Mode through `conversation.search({ mode: "attachment", index })`.

Drafts are saved with local conversations; branching uses the file snapshot associated with the chosen reply. To keep source out of tool observations, pass a draft directly from `await fs.read(path)` to a host tool inside Playground, then return only the receipt. Hosts using the headless session may supply their own `PlaygroundFileStore`.

The `prepack` script rebuilds the library. Validate the tarball in a separate consumer before publishing. Tio integration currently uses local link; npm publication remains gated on explicit integration acceptance. The historical `scripts/publish.mjs` manages Git tags, and does not publish this npm package.
