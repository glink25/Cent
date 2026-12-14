# Cent CLI

Read and write one Cent ledger directory with Node.js 22 or later. Use the
directory containing `meta.json`, such as a GitHub/Gitee checkout, a local
WebDAV/S3 copy, or an individual book under a selected folder.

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

```sh
npx -y @glink25/cent-cli list --dir ./my-ledger
npx -y @glink25/cent-cli ledger query-bills --dir ./my-ledger --json
npx -y @glink25/cent-cli skill install --agent codex
npx -y @glink25/cent-cli skill install --agent claude-code
```

Use `skill install --skills-dir /path/to/skills` for another client. It creates
`cent/SKILL.md` in that directory. Use `--force` to replace a changed installation.
The skill links to Cent's source, ledger design principles, Widget API 2.0,
and import documentation.

Interactive runs can check npm for a newer version and show its release
highlights. Set `CENT_CLI_NO_UPDATE_CHECK=1` to disable the check. To upgrade a
global installation, run `npm install -g @glink25/cent-cli@latest`. For a one-off
run, use `npx -y @glink25/cent-cli@latest <command>`.

Run `cent-cli --help` for commands and `<command> --help --json` for a command's
input schema. Data commands default to empty arguments and read JSON from stdin
when given `--input -`, or from a file when given `--input <file>`. Query parameters
use integer amounts at scale 10,000 and epoch milliseconds. Use `offset` and
`limit` to request a page and pass its `nextOffset` to get the next one.

For example, preview a bill import for a folder-mode ledger:

```sh
printf '%s' '{"items":[{"type":"expense","categoryId":"food","amount":125000,"time":1767225600000,"comment":"Lunch"}]}' |
  npx -y @glink25/cent-cli ledger import-bills --dir ./my-ledger --viewer-id me --input -
```

Add `--apply` to write. Use `--viewer-id-number` for an account with a numeric
Cent ID, such as GitHub/Gitee accounts. A preview's generated record IDs are
provisional. A write receipt gives the applied record IDs and changed files.

Before writing, finish pending uploads on other devices and update the local
copy. After writing, review the resulting changes and sync with Git or the
existing storage client. Ledger commands work on local files. To preview widget
rendering, open a test copy of the ledger in Cent, preferably in a private
browser window.

If a process stopped partway through a write, close any other writers and run
`cent-cli recover --dir <ledger>` on the device that started it. Recovery checks
the recorded file digests and reports whether the changes had been applied or
were rolled back. Preserve the affected files and the transaction directory if
recovery reports a conflict.

## Development and release

From the Web repository, run `pnpm --filter @glink25/cent-cli test` and
`pnpm --filter @glink25/cent-cli lint` separately from the commit hook.
Update `version` and `centCliReleaseNotes` in the package manifest, then run
`pnpm --filter @glink25/cent-cli pack`. Try the generated tarball with
`npx -y --package /path/to/glink25-cent-cli-<version>.tgz cent-cli --help`.
With a maintainer account authorized for `@glink25`, publish the verified
tarball with `npm publish /path/to/package.tgz --access public`.
