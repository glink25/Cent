import { readFile } from "node:fs/promises";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { parseWithSchema } from "@glink25/agent-core/assistant/shared";
import type { Tool } from "@glink25/agent-core/assistant/type";
import { z } from "zod";
import { patchActions, target } from "@/agent/change-plan";
import { createMutationTools } from "@/agent/mutation-rules";
import { createDataOperations } from "@/agent/operations";
import { listWidgets, listWidgetsInput } from "@/agent/widget-data";
import { installSkill } from "./install-skill";
import { agentSnapshot, planFiles, readBook, type Viewer } from "./store";
import { commit, recover } from "./transaction";
import { notifyUpdate } from "./update-check";

const commands = new Map<string, string>([
    ["list", "query"],
    ["ledger query-bills", "query"],
    ["ledger aggregate-bills", "aggregate"],
    ["ledger get-metadata", "metadata"],
    ["ledger list-objects", "listLedgerObjects"],
    ["ledger import-bills", "importBills"],
    ["ledger modify-bills", "modifyBills"],
    ["ledger edit-metadata", "editLedgerMetadata"],
    ["widgets list", "widgets"],
    ["widgets modify-widget", "modifyWidget"],
    ["attachments read-bill-image", "readBillAttachment"],
]);

const usage = `Usage: cent-cli <command> [options]

A ledger is a directory containing meta.json, optional ledger-*.json bill
chunks and assets/. --dir points to ONE ledger, not its parent folder.
For cent-test/{cent-journal-a,dairy,other}, Cent folder sync selects cent-test;
CLI selects --dir ./cent-test/dairy (or ./cent-test/cent-journal-a).
In Cent: select Folder sync, choose the parent directory, then add an existing
ledger from the discovered list. Use Cent's New ledger action to create one.
The CLI does not create ledgers. No cent/ wrapper or storage ID file is needed.

Data commands: --dir <ledger-directory> [--input <file|->]
  ${[...commands.keys()].join("\n  ")}

  --viewer-id <id>           Cent user ID as text
  --viewer-id-number <id>    Cent user ID as a safe integer (GitHub/Gitee)
  --apply                    Apply a write. The default is a preview.
  --json                     Output JSON from list or command help
  --help                     Show the command's input schema and examples

skill install --agent <codex|claude-code> [--force]
skill install --skills-dir <directory> [--force]
  Install the Cent skill for links to Cent source, design and Widget API docs.
recover --dir <ledger-directory>

Example:
  printf '%s' '{"filter":{"type":"expense"},"limit":20}' |
    cent-cli list --dir ./my-ledger --input -
`;

function json(value: unknown) {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function formatAmount(amount: number, scale: number) {
    const absolute = BigInt(Math.abs(amount));
    const divisor = BigInt(scale);
    const whole = absolute / divisor;
    const fraction = (absolute % divisor)
        .toString()
        .padStart(String(scale).length - 1, "0");
    return `${amount < 0 ? "-" : ""}${whole}.${fraction}`;
}

function terminalCell(cell: unknown) {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Prevent field content from writing terminal controls.
    return String(cell ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, " ");
}

function displayList(result: unknown) {
    const { items, amountScale, currency, matchedCount, nextOffset } =
        result as {
            items: Record<string, unknown>[];
            amountScale: number;
            currency: string;
            matchedCount: number;
            nextOffset: number | null;
        };
    process.stdout.write(
        "Time (UTC)\tType\tAmount\tCategory ID\tBill ID\tComment\n",
    );
    for (const { time, type, amount, id, categoryId, comment } of items) {
        const date = typeof time === "number" ? new Date(time) : undefined;
        const day =
            date && Number.isFinite(date.getTime()) ? date.toISOString() : time;
        const amountLabel =
            typeof amount === "number"
                ? `${formatAmount(amount, amountScale)} ${currency}`
                : "";
        const columns = [day, type, amountLabel, categoryId, id, comment];
        process.stdout.write(columns.map(terminalCell).join("\t") + "\n");
    }
    process.stdout.write(
        `${items.length} of ${matchedCount} bills${nextOffset === null ? "" : ` | nextOffset ${nextOffset}`}\n`,
    );
}

function readViewer(textId?: string, numberId?: string): Viewer | undefined {
    if (textId !== undefined && numberId !== undefined)
        throw new Error("Use either --viewer-id or --viewer-id-number.");
    if (numberId !== undefined) {
        const id = Number(numberId);
        if (!/^-?[0-9]+$/.test(numberId) || !Number.isSafeInteger(id))
            throw new Error("--viewer-id-number must be a safe integer.");
        return id;
    }
    if (
        textId !== undefined &&
        (!textId.trim() ||
            ["__proto__", "constructor", "prototype"].includes(textId))
    )
        throw new Error("Invalid --viewer-id.");
    return textId;
}

function parseCommandLine() {
    return parseArgs({
        allowPositionals: true,
        options: {
            dir: { type: "string" },
            input: { type: "string" },
            "viewer-id": { type: "string" },
            "viewer-id-number": { type: "string" },
            apply: { type: "boolean" },
            json: { type: "boolean" },
            help: { type: "boolean", short: "h" },
            agent: { type: "string" },
            "skills-dir": { type: "string" },
            force: { type: "boolean" },
        },
    });
}

async function main({
    positionals,
    values,
}: ReturnType<typeof parseCommandLine>) {
    const command = positionals.join(" ");
    if (
        !command ||
        (values.help && ["skill install", "recover"].includes(command))
    ) {
        process.stdout.write(usage);
        return;
    }
    const ensureOptions = (names: string[]) => {
        for (const option of Object.keys(values)) {
            if (!names.includes(option))
                throw new Error(`--${option} is unavailable for ${command}.`);
        }
    };
    if (command === "skill install") {
        ensureOptions(["agent", "skills-dir", "force"]);
        json(
            await installSkill(
                values.agent,
                values["skills-dir"],
                values.force,
            ),
        );
        return;
    }
    if (command === "recover") {
        ensureOptions(["dir"]);
        if (!values.dir) throw new Error("A local ledger --dir is required.");
        json(await recover(values.dir));
        return;
    }
    const name = commands.get(command);
    if (!name)
        throw new Error(`Unknown command: ${command}. Run cent-cli --help.`);
    ensureOptions([
        "dir",
        "input",
        "viewer-id",
        "viewer-id-number",
        "apply",
        "json",
        "help",
    ]);
    const viewer = readViewer(values["viewer-id"], values["viewer-id-number"]);
    const getBook = () => {
        if (!values.dir) throw new Error("A local ledger --dir is required.");
        return readBook(values.dir);
    };
    const tools: Tool[] = [
        ...createDataOperations({
            snapshot: async () => agentSnapshot(await getBook(), viewer),
            encodeAttachment: async (blob) =>
                Buffer.from(await blob.arrayBuffer()).toString("base64"),
        }),
        ...createMutationTools({
            async proposeChange(_ctx, resource, operation, prepare) {
                if (viewer === undefined)
                    throw new Error(
                        "Writes require --viewer-id or --viewer-id-number.",
                    );
                const book = await getBook();
                const { patches } = await prepare({ ...book, viewer });
                const actions = patchActions(book.meta, patches);
                const changes = planFiles(book, actions);
                if (values.apply) await commit(book.dir, book.files, changes);
                return {
                    status: values.apply ? "applied" : "preview",
                    resource,
                    operation,
                    targets: patches.map((patch) => target(patch)),
                    recordIds: patches.flatMap((patch) =>
                        "id" in patch
                            ? [patch.id]
                            : patch.recordId
                              ? [patch.recordId]
                              : [],
                    ),
                    files: [...changes.keys()],
                    ...(resource === "widgets" && operation !== "delete"
                        ? {
                              widgetValidation: "static",
                              browserPreview: "pending",
                          }
                        : {}),
                };
            },
        }),
        {
            name: "widgets",
            describe: "Read persisted widget source and configuration.",
            argSchema: listWidgetsInput,
            returnSchema: z.unknown(),
            handler: async (input) =>
                listWidgets(
                    (await getBook()).meta,
                    listWidgetsInput.parse(input).id,
                ),
        },
    ];
    const tool = tools.find((candidate) => candidate.name === name)!;
    if (values.help) {
        const schema =
            tool.argSchema &&
            z.toJSONSchema(tool.argSchema as z.ZodType, { io: "input" });
        const detail =
            name === "modifyWidget"
                ? "Create, update or delete persisted widget source and configuration. Preview widget behavior in a browser."
                : tool.describe;
        const description =
            tool.effect === "write"
                ? `${detail}\nUse --apply to write.`
                : detail;
        if (values.json) json({ command, description, schema });
        else
            process.stdout.write(
                `${command}\n${description}\n\nInput JSON (--input - or --input <file>)\n${JSON.stringify(schema, null, 2)}\n`,
            );
        return;
    }
    if (values.apply && tool.effect !== "write")
        throw new Error(`--apply is unavailable for ${command}.`);
    const input =
        values.input === undefined
            ? {}
            : JSON.parse(
                  values.input === "-"
                      ? await text(process.stdin)
                      : await readFile(values.input, "utf8"),
              );
    if (
        ["query", "listLedgerObjects"].includes(name) &&
        input?.cursor !== undefined
    )
        throw new Error("Use offset and limit for CLI pagination.");
    const args = parseWithSchema(tool.argSchema, input);
    const result = parseWithSchema(
        tool.returnSchema,
        await tool.handler(args, {
            history: [],
            tools,
            resources: new Map(),
        }),
    );
    if (command === "list" && !values.json) displayList(result);
    else if (
        ["query", "listLedgerObjects"].includes(name) &&
        result &&
        typeof result === "object"
    ) {
        const { nextCursor, ...page } = result as Record<string, unknown>;
        json(page);
    } else json(result);
}

try {
    const args = parseCommandLine();
    await main(args);
    if (!args.values.json) await notifyUpdate();
} catch (error) {
    process.stderr.write(
        `cent-cli: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
}
