# Chaty Code Mode

The model sends `codemode({ code })`. Use JavaScript in an async arrow function and return a small result.

```js
async () => {
    const { items } = await ledger.queryBills({ fields: ["id", "amount"] });
    return { total: items.length, sample: items.slice(0, 3) };
}
```

`codemode.search(query)` returns matching capability paths. `codemode.describe(path)` supplies full contracts on demand. The outer tool advertises an index from the runtime catalog. `conversation.search` handles history, archived results, and uploaded attachments. The same capability catalog controls execution. Chaty keeps full intermediate tool results in the execution and projects an oversized final result into a preview with a stable conversation reference. Hosts can choose additional direct tools with `directTools`.

The thin browser approach follows the [Chaty Harness article](https://glink25.github.io/post/Chaty---%E5%A6%82%E4%BD%95%E5%9C%A8Web%E4%B8%8A%E5%AE%9E%E7%8E%B0Harness/) and the [Cloudflare Code Mode model interface](https://developers.cloudflare.com/agents/tools/codemode/how-it-works/). Cent runs code in a dedicated Worker inside its own iframe sandbox. This keeps long-running scripts off the UI thread and allows Cent to suspend a capability call for its own approval protocol. The [Cloudflare browser executor](https://developers.cloudflare.com/agents/tools/codemode/browser/) documents different timeout and approval behavior.

An iframe with `allow-scripts` alone has an opaque origin. The [Storage Standard](https://storage.spec.whatwg.org/#obtain-a-storage-key) rejects persistent storage keys for opaque origins. IndexedDB reports a `SecurityError` and [Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html) denies access. Cent terminates the Worker and disposes of its channels, iframe and object URLs. The assistant's explicitly authorized `fs` capability stores files separately, scoped to a conversation.

Web fetch uses `credentials: "omit"`, CORS and `redirect: "error"`. A supplied proxy must allow browser CORS. Every POST shows its destination and body for approval, including when the user remembered access for reads. The [Fetch Standard](https://fetch.spec.whatwg.org/#main-fetch) requires automatic redirect following for cross-origin `no-cors`, so the tool returns an explicit incompatibility error when that mode is requested.

Run `node scripts/qa/run-code-mode.mjs` from the Web repo after installing dependencies. Set `CHROME_BIN` when Chromium is installed outside the standard macOS location or Linux PATH. The script uses an isolated browser profile and loopback fixtures.

## Cent 3.1.1 verification

The Chromium production-build probe passed storage isolation, cancellation, file-store upgrade, statement import, cookie omission and large-response checks. One 35-sample run measured p95 startup at 2.9 ms for the existing Worker, 6.7 ms for Safe and 3.6 ms for the warmed Fast frame. The standalone minified and gzipped modules were 2,489 bytes for the existing Worker and 2,685 bytes for the shared candidate. This run did not meet the agreed performance gate for either candidate.

Web widgets use the Cent 3.1 Widget v2 runner. Each render or event creates a Dedicated Worker and terminates it when the operation finishes.

Chaty stores the conversation list and per-conversation records in `chaty-v1`. Each loaded conversation owns its own draft, files, model stream and approval queue. The browser probe also covers switching while a native preview is waiting and displaying a single toast for a storage read failure.
