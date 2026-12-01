---
name: playground
description: Run JavaScript, create downloadable conversation files (including images), and invoke host operations.
---

Call discover once to get the current operation schemas. Native playground accepts {code,args?}; code exports a default function, usually async. Call declared code operations as await tools.NAME(args). getFile(index) returns an actual File from this conversation (1-based cumulative index); use await file.text(). No network or DOM access is required.

In Chaty conversations, use relative paths with letters, numbers, underscores, dots, hyphens and slash-separated folders. Use await fs.list(), await fs.read(path, {start, end}) for text (optional zero-based UTF-16 range, end exclusive), await fs.readBytes(path) for a Uint8Array, and await fs.remove(path). Call await fs.write(path, data) with a string for UTF-8 text or a Blob, ArrayBuffer, or Uint8Array for binary files. To edit text, read it, modify the string in JavaScript, then write it back. Files are available across turns.

To give the user a file, write it successfully in Playground, then link to that exact path in your final reply. For example, await fs.write("reports/report.md", "# Summary\n...") and reply with `[Download report](chatyfile:///reports/report.md)`. To generate a drawing, write the SVG source to `images/drawing.svg` and reply with `[Download drawing](chatyfile:///images/drawing.svg)`. PNG and other binary formats work the same way using bytes. Return a short receipt from Playground instead of returning the file contents or embedding a data URL. Links use the file version at the end of the reply.

When the host is Cent, for annual reports, use tools.aggregate with epoch-millisecond [start,end) bounds and an explicit IANA timezone. Amounts from query/aggregate are integer base currency units at scale 10000; divide once for display. Query items are paginated; statistics cover all matches. Use tools.metadata to resolve category IDs, including widget-generated metadata. Data reads within one execution reuse a snapshot; start a new execution after mutations to refresh it. Return concise computed results; do not return the whole ledger.

In Cent, for widgets, load cent-principles and the widget skill, generate API 2.0 source, and run tools.validateWidget. Use the installation tool listed by the host. When modifyWidget is available, use action create to propose installation, or action update to revise an existing instance while preserving its storage. Use tools.widgets to inspect installed source. Report cancellation honestly.

Stage multiple writes in one script only when discover lists those operations for Code Mode. Hosts with batch writes show one approval after the script succeeds. A staged result is awaiting approval; report success only after receiving the change receipt.
