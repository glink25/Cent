---
name: code-mode
description: Run JavaScript, create downloadable conversation files (including images), and invoke host operations.
---

In Chaty Code Mode, call `codemode({code})` with an async JavaScript arrow function, such as `async () => { return await codemode.search("ledger"); }`. Use `codemode.describe(path)` for focused types, then await the namespaced operation. `conversation.search({ mode: "search" })` lists recent messages and uploads. Read an upload inside a script with `(await conversation.search({ mode: "attachment", index: 1 })).file`. Use mode `inspectImage` to ask the image model a question about an upload.

In Chaty conversations, use relative paths with letters, numbers, underscores, dots, hyphens and slash-separated folders. Use await fs.list(), await fs.read(path, {start, end}) for text (optional zero-based UTF-16 range, end exclusive), await fs.readBytes(path) for a Uint8Array, and await fs.remove(path). Call await fs.write(path, data) with a string for UTF-8 text or a Blob, ArrayBuffer, or Uint8Array for binary files. To edit text, read it, modify the string in JavaScript, then write it back. Files are available across turns.

To give the user a file, write it successfully in Code Mode, then link to that exact path in your final reply. For example, await fs.write("reports/report.md", "# Summary\n...") and reply with `[Download report](chatyfile:///reports/report.md)`. To generate a drawing, write the SVG source to `images/drawing.svg` and reply with `[Download drawing](chatyfile:///images/drawing.svg)`. PNG and other binary formats work the same way using bytes. Return a short receipt from Code Mode instead of returning the file contents or embedding a data URL. Links use the file version at the end of the reply.

When the host is Cent, for annual reports, use `ledger.aggregateBills` with epoch-millisecond [start,end) bounds and an explicit IANA timezone. Amounts from ledger queries and aggregates are integer base currency units at scale 10000; divide once for display. Queries collect all matches by default; a supplied limit requests a page. Use `ledger.getMetadata` to resolve category IDs, including widget-generated metadata. Data reads within one execution reuse a snapshot; start a new execution after mutations to refresh it. Return concise computed results; do not return the whole ledger.

In Cent, for widgets, load cent-principles and the widget skill, generate API 2.0 source, and run `widgets.validateWidget`. Use the installation tool listed by the host. Prefer `widgets.createWidget` for a new instance when available. Otherwise use `widgets.modifyWidget` action create; use action update to revise an existing instance while preserving its storage. Use `widgets.list` to inspect installed source. Report cancellation honestly.

Stage multiple writes in one script only when discovery lists those operations for Code Mode. Hosts with batch writes show one approval after the script succeeds. A staged result is awaiting approval; report success only after receiving the change receipt.

For a new widget, prefer `widgets.createWidget({code})` when the host exposes it: it opens the dedicated preview/editor. Use `widgets.modifyWidget` for updates or removals, or creation when the host has no dedicated editor. For bill imports use `ledger.importBills`, which opens the host import preview where available. `ledger.editMetadata` is for ledger configuration. Respect cancellation and never fall back to another write tool after the user cancels a preview. Report success only from a saved/imported result.
