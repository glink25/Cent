---
name: cent
description: Use for Cent ledger searches, summaries, imports, edits, configuration, attachments, or widgets, and for questions about Cent's open-source code, ledger design, or Widget API.
---

## Find Cent documentation

Open the source that fits the task. You can read these public documents without a ledger.

- For app behavior or implementation, start with the [Cent README](https://raw.githubusercontent.com/glink25/oncent-next/main/README.md), then search the [open-source repository](https://github.com/glink25/oncent-next) for the relevant code.
- For the ledger model, amount conventions, accounts, transfers, or reimbursements, read the [Cent design principles](https://raw.githubusercontent.com/glink25/oncent-next/main/apps/cent/src/agent/cent-principles.md).
- Before creating or changing a widget, read both the [widget authoring skill](https://raw.githubusercontent.com/glink25/oncent-next/main/apps/cent/src/components/assistant/tools/widget-tool/skill.md) and the [Widget API 2.0 specification](https://raw.githubusercontent.com/glink25/oncent-next/main/apps/cent/src/components/widget/core/WIDGET_V2_API.md).
- For the import format supported by Cent, read the [smart import guide](https://raw.githubusercontent.com/glink25/oncent-next/main/docs/contributing/smart-import.md). For the CLI import command's input schema, run `ledger import-bills --help --json`.

## Read the ledger

Use `npx -y @glink25/cent-cli` with the path to one existing ledger directory containing `meta.json` and any `ledger-*.json` chunks. Use the CLI to read and write those files. Ask which ledger the user means if more than one matches. A browser-only offline ledger needs to be moved to a file-backed Cent ledger first.


A file-backed Cent ledger is one directory containing an object-valued
`meta.json`, optional `ledger-*.json` bill chunks, and optional `assets/`
attachments. An empty ledger may have only `meta.json`.

For `cent-test/{cent-journal-a,dairy,other}`, if the first two contain valid
`meta.json` files, Cent discovers two ledgers. In Cent, choose **Folder** sync,
select the parent `cent-test`, then use the ledger list's add-existing action
to select a discovered ledger. Use Cent's new-ledger action to create a ledger.
The CLI does not create or register ledgers in the app: pass one child directory,
for example `--dir ./cent-test/dairy` or `--dir ./cent-test/cent-journal-a`.
Directory names do not need a `cent-journal-` prefix. No extra `cent/` wrapper
or `cent-storage-id` marker is required. For an old folder-mode layout, reselect
the old `cent` subdirectory in Cent; do not move or rewrite the ledger files.

- Use `ledger get-metadata --dir <ledger>` to resolve category, tag, currency and member IDs. Use `--viewer-id <name>` for a text ID or `--viewer-id-number <id>` for a numeric Cent ID. Folder mode normally uses the text ID `me`. A Git username is different from a numeric Cent user ID.
- Use `ledger query-bills` or `list --json` for individual bills, `ledger aggregate-bills` for totals, and `ledger list-objects` for budgets, saved filters, scheduled bills and widget configuration. Use the returned `nextOffset` with the same filters to read another page. Use `widgets list` for widget source or `attachments read-bill-image` with a bill ID and attachment ID for a locally available image.
- Run a data command with `--help --json` for its input schema. Pass arguments via `--input -` (stdin) or `--input <file>`. Amounts in tool JSON are integers scaled by 10,000. Time is epoch milliseconds and date bounds are inclusive start, exclusive end.

## Make a change

1. Identify the account, target records and sync method. Before changing files, confirm that other devices have finished uploading their pending Cent changes and that the latest remote state is in the local ledger directory. Keep concurrent device edits or background uploads paused until the local change has been reviewed. If freshness cannot be verified, ask the user for the sync status before writing.
2. Use `ledger import-bills`, `ledger modify-bills`, `ledger edit-metadata` or `widgets modify-widget` with the correct viewer and exact record IDs. Run the command without `--apply` and review the preview. For deletions or substantial edits, use a backup or test copy. Apply the intended operation with `--apply`, check the receipt, then query again when useful. New IDs from a preview are provisional. If the outcome is unclear after an interruption, verify the ledger before retrying an import.
3. Inspect the resulting file changes. Sync manually with the existing workflow and within the user's authorization. For GitHub or Gitee, confirm the checkout and branch, fetch or pull the latest updates before writing, and inspect the resulting diff before deciding whether to commit and push. For WebDAV or S3, refresh and upload changed files using the configured client. In folder mode, account for any separate folder sync service and refresh other devices after the changes propagate. Report whether the change was applied locally and whether it was propagated.
4. For widgets, check the declared permissions and inspect the source. To see how a widget runs, open a test ledger copy in Cent in a browser, preferably in a private window. Verify rendering and the relevant interactions there. CLI validation checks static metadata.

Example read:

```sh
printf '%s' '{"filter":{"type":"expense"},"limit":20}' |
  npx -y @glink25/cent-cli ledger query-bills --dir ./my-ledger --input -
```
