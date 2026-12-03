# Chaty Code Mode

The model sends `codemode({ code })`. Use JavaScript in an async arrow function and return a small result.

```js
async () => {
    const { items } = await ledger.queryBills({ fields: ["id", "amount"] });
    return { total: items.length, sample: items.slice(0, 3) };
}
```

`codemode.search(query)` returns matching capability paths. `codemode.describe(path)` supplies method types on demand. The same capability catalog controls execution. Chaty keeps full intermediate tool results in the execution and projects an oversized final result into a preview with a stable conversation reference. Hosts can choose additional direct tools with `directTools`.

The thin browser approach follows the [Chaty Harness article](https://glink25.github.io/post/Chaty---%E5%A6%82%E4%BD%95%E5%9C%A8Web%E4%B8%8A%E5%AE%9E%E7%8E%B0Harness/) and the [Cloudflare Code Mode model interface](https://developers.cloudflare.com/agents/tools/codemode/how-it-works/). Cent runs code in a dedicated Worker inside its own iframe sandbox. This keeps long-running scripts off the UI thread and allows Cent to suspend a capability call for its own approval protocol. The [Cloudflare browser executor](https://developers.cloudflare.com/agents/tools/codemode/browser/) documents different timeout and approval behavior.

An iframe with `allow-scripts` alone has an opaque origin. The [Storage Standard](https://storage.spec.whatwg.org/#obtain-a-storage-key) rejects persistent storage keys for opaque origins. IndexedDB reports a `SecurityError` and [Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html) denies access. Cent terminates the Worker and disposes of its channels, iframe and object URLs. The assistant's explicitly authorized `fs` capability stores files separately, scoped to a conversation.

Web fetch uses `credentials: "omit"`, CORS and `redirect: "error"`. A supplied proxy must allow browser CORS. The [Fetch Standard](https://fetch.spec.whatwg.org/#main-fetch) requires automatic redirect following for cross-origin `no-cors`, so the tool returns an explicit incompatibility error when that mode is requested.

Run `node scripts/qa/run-code-mode.mjs` from the Web repo after installing dependencies. Set `CHROME_BIN` when Chromium is installed outside the standard macOS location or Linux PATH. The script uses an isolated browser profile and loopback fixtures.
