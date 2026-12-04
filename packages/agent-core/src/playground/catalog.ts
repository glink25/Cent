import { z } from "zod";
import type { Tool } from "../assistant/type";

const paths: Record<string, string> = {
    query: "ledger.queryBills",
    aggregate: "ledger.aggregateBills",
    metadata: "ledger.getMetadata",
    listLedgerObjects: "ledger.listObjects",
    readBillAttachment: "attachments.readBillImage",
    importBills: "ledger.importBills",
    modifyBills: "ledger.modifyBills",
    editLedgerMetadata: "ledger.editMetadata",
    getChangeStatus: "ledger.getChangeStatus",
    widgets: "widgets.list",
    createWidget: "widgets.createWidget",
    modifyWidget: "widgets.modifyWidget",
    validateWidget: "widgets.validateWidget",
    fetch: "network.fetch",
    nativeFetch: "network.fetch",
    getEnv: "context.getEnvironment",
    getCurrentTime: "context.getCurrentTime",
    listSkills: "skills.list",
    loadSkill: "skills.load",
    readConversation: "conversation.read",
    readReferences: "context.readReferences",
    inspectImage: "attachments.inspectImage",
    showZenStep: "zen.showStep",
    decideZenFocus: "zen.decideFocus",
    readZenHistory: "zen.readHistory",
};

type Schema = Record<string, unknown>;

function typeFrom(schema: Schema | undefined): string {
    if (!schema) return "unknown";
    if ("const" in schema) return JSON.stringify(schema.const);
    if (Array.isArray(schema.enum))
        return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
    const alternatives = schema.anyOf ?? schema.oneOf;
    if (Array.isArray(alternatives))
        return alternatives.map(typeFrom).join(" | ");
    if (Array.isArray(schema.type))
        return schema.type
            .map((type) => typeFrom({ ...schema, type }))
            .join(" | ");
    if (schema.type === "array")
        return `Array<${typeFrom(schema.items as Schema)}>`;
    if (schema.type === "object" || schema.properties) {
        const required = Array.isArray(schema.required) ? schema.required : [];
        const fields = Object.entries(
            (schema.properties ?? {}) as Record<string, Schema>,
        );
        if (!fields.length && schema.additionalProperties !== false)
            return "Record<string, unknown>";
        return (
            "{ " +
            fields
                .map(
                    ([name, value]) =>
                        `${JSON.stringify(name)}${required.includes(name) ? "" : "?"}: ${typeFrom(value)}`,
                )
                .join("; ") +
            " }"
        );
    }
    if (schema.type === "integer") return "number";
    return ["number", "string", "boolean", "null"].includes(String(schema.type))
        ? String(schema.type)
        : "unknown";
}

function schemaFor(tool: Tool, direction: "input" | "output") {
    const schema = direction === "input" ? tool.argSchema : tool.returnSchema;
    if (!schema) return undefined;
    try {
        return z.toJSONSchema(schema, { unrepresentable: "any" }) as Schema;
    } catch {
        return undefined;
    }
}

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const unsafe = new Set(["__proto__", "prototype", "constructor"]);

const fileMethods = {
    "fs.list": "(): Promise<Array<{ path: string; bytes: number }>>",
    "fs.read":
        "(path: string, range?: {start: number; end?: number}): Promise<string>",
    "fs.readBytes": "(path: string): Promise<Uint8Array>",
    "fs.write":
        "(path: string, data: string | Blob | ArrayBuffer | Uint8Array): Promise<{ path: string }>",
    "fs.remove": "(path: string): Promise<{ path: string }>",
};

const fileDescriptions = {
    "fs.list": "List files in the current conversation.",
    "fs.read":
        "Read UTF-8 text. Optional range uses zero-based UTF-16 indices and an exclusive end.",
    "fs.readBytes": "Read binary file contents.",
    "fs.write": "Create or replace a conversation file at a relative path.",
    "fs.remove": "Remove a conversation file.",
};

export function createCatalog(
    tools: Tool[],
    allowWrites: boolean,
    hasFiles = false,
) {
    const methods = new Map<string, Tool>();
    for (const tool of tools) {
        if (["discover", "codemode", "playground"].includes(tool.name))
            continue;
        if (!tool.exposure?.code && !tool.codePath) continue;
        if (tool.effect === "write" && !allowWrites && !tool.codeWithoutBatch)
            continue;
        const path =
            tool.codePath ??
            (Object.hasOwn(paths, tool.name)
                ? paths[tool.name]
                : `tools.${tool.name.replace(/[^a-zA-Z0-9_]/g, "_")}`);
        const parts = path.split(".");
        if (
            parts.length !== 2 ||
            parts.some((part) => !identifier.test(part) || unsafe.has(part)) ||
            ["codemode", "fs"].includes(parts[0])
        )
            continue;
        if (methods.has(path))
            throw new Error(`Duplicate Code Mode method: ${path}`);
        methods.set(path, tool);
    }
    const capabilities = new Map(
        [...methods].map(([path, tool]) => [
            path,
            {
                description: tool.describe,
                aliases: `${tool.name} ${tool.label ?? ""}`,
                signature: () => {
                    const input =
                        tool.inputJsonSchema ?? schemaFor(tool, "input");
                    const output =
                        tool.outputJsonSchema ?? schemaFor(tool, "output");
                    const parameters = input ? `input: ${typeFrom(input)}` : "";
                    const pagination = ["query", "listLedgerObjects"].includes(
                        tool.name,
                    )
                        ? " Omitting limit collects all matching pages. Supply limit for an explicit page."
                        : "";
                    return `${path}(${parameters}): Promise<${typeFrom(output)}>
${tool.describe}${pagination}`;
                },
            },
        ]),
    );
    if (hasFiles)
        for (const path of Object.keys(
            fileMethods,
        ) as (keyof typeof fileMethods)[]) {
            const description = fileDescriptions[path];
            capabilities.set(path, {
                description,
                aliases: "files file system 文件 读写",
                signature: () => `${path}${fileMethods[path]}
${description}`,
            });
        }
    return {
        methods,
        search(query: unknown) {
            if (typeof query !== "string")
                throw new Error("Expected a search string");
            const terms = query.toLowerCase().trim().split(/\s+/);
            const matches = [...capabilities]
                .map(([path, tool]) => {
                    const text =
                        `${path} ${tool.aliases} ${tool.description}`.toLowerCase();
                    const [connector, method] = path.split(".");
                    return {
                        path,
                        connector,
                        method,
                        kind: "method" as const,
                        description: tool.description,
                        score: terms.filter((term) => text.includes(term))
                            .length,
                    };
                })
                .filter(({ score }) => score > 0)
                .sort(
                    (a, b) => b.score - a.score || a.path.localeCompare(b.path),
                );
            return {
                results: matches.slice(0, 50),
                total: matches.length,
                truncated: matches.length > 50,
            };
        },
        describe(target: unknown) {
            if (typeof target !== "string")
                throw new Error("Expected a capability path");
            const selected = [...capabilities].filter(
                ([path]) => path === target || path.startsWith(target + "."),
            );
            if (!selected.length)
                throw new Error(`Unknown Code Mode capability: ${target}`);
            const types = selected
                .map(([, entry]) => entry.signature())
                .join("\n\n");
            const method = capabilities.get(target);
            return {
                path: target,
                kind: method ? "method" : "connector",
                ...(method ? { description: method.description } : {}),
                types,
            };
        },
    };
}

export function codeBindings(paths: Iterable<string>): string {
    const namespaces = new Map<string, string[]>();
    for (const path of paths) {
        const [namespace, method] = path.split(".");
        const bindings = namespaces.get(namespace) ?? [];
        bindings.push(
            `[${JSON.stringify(method)}]: (input = {}) => globalThis.__CALL_HOST__(${JSON.stringify(path)}, input)`,
        );
        namespaces.set(namespace, bindings);
    }
    return [...namespaces]
        .map(
            ([namespace, methods]) =>
                `const ${namespace} = Object.freeze({ ${methods.join(",")} });`,
        )
        .join("\n");
}
