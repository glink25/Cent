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
    readReferences: "context.readReferences",
    showZenStep: "zen.showStep",
    decideZenFocus: "zen.decideFocus",
    readZenHistory: "zen.readHistory",
};

type Schema = Record<string, unknown>;

function schemaObject(value: unknown): Schema | undefined {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Schema)
        : undefined;
}

function typeFrom(
    schema: Schema | undefined,
    root = schema,
    depth = 8,
    annotated = true,
): string {
    if (!schema || depth < -1) return "unknown";
    const child = (value: unknown) =>
        typeFrom(schemaObject(value), root, depth - 1, annotated);
    if (typeof schema.$ref === "string" && schema.$ref.startsWith("#/")) {
        let target = root;
        for (const token of schema.$ref.slice(2).split("/")) {
            const key = token.replace(/~1/g, "/").replace(/~0/g, "~");
            target =
                target && Object.hasOwn(target, key)
                    ? schemaObject(target[key])
                    : undefined;
        }
        return child(target);
    }
    if ("const" in schema) return JSON.stringify(schema.const);
    if (Array.isArray(schema.enum))
        return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
    const alternatives = schema.anyOf ?? schema.oneOf;
    if (Array.isArray(alternatives)) return alternatives.map(child).join(" | ");
    if (Array.isArray(schema.allOf))
        return schema.allOf.map((value) => `(${child(value)})`).join(" & ");
    if (Array.isArray(schema.type))
        return schema.type
            .map((type) => child({ ...schema, type }))
            .join(" | ");
    if (Array.isArray(schema.prefixItems))
        return `[${schema.prefixItems.map(child).join(", ")}]`;
    if (schema.type === "array") return `Array<${child(schema.items)}>`;
    if (schema.type === "object" || schema.properties) {
        if (depth < 0) return "Record<string, unknown>";
        const required = Array.isArray(schema.required) ? schema.required : [];
        const fields = Object.entries(schemaObject(schema.properties) ?? {});
        if (!fields.length)
            return schema.additionalProperties === false
                ? "Record<string, never>"
                : `Record<string, ${child(schema.additionalProperties)}>`;
        const properties = fields.map(([name, value]) => {
            const field = schemaObject(value);
            const notes = annotated && field ? schemaNotes(field) : "";
            return `${notes ? `/** ${notes} */ ` : ""}${JSON.stringify(name)}${required.includes(name) ? "" : "?"}: ${child(field)}`;
        });
        if (schemaObject(schema.additionalProperties))
            return `{ ${properties.join("; ")} } & Record<string, ${child(schema.additionalProperties)}>`;
        return `{ ${properties.join("; ")} }`;
    }
    if (schema.type === "integer") return "number";
    return ["number", "string", "boolean", "null"].includes(String(schema.type))
        ? String(schema.type)
        : "unknown";
}

function schemaNotes(schema: Schema) {
    return [
        typeof schema.description === "string" ? schema.description : "",
        typeof schema.format === "string" ? `Format: ${schema.format}.` : "",
        "default" in schema
            ? `Default: ${JSON.stringify(schema.default)}.`
            : "",
        ...[
            "minimum",
            "maximum",
            "exclusiveMinimum",
            "exclusiveMaximum",
            "minItems",
            "maxItems",
            "minLength",
            "maxLength",
        ]
            .filter((key) => typeof schema[key] === "number")
            .map((key) => `${key}: ${schema[key]}.`),
    ]
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .replaceAll("*/", "* /");
}

function schemaFor(tool: Tool, direction: "input" | "output") {
    const schema = direction === "input" ? tool.argSchema : tool.returnSchema;
    if (!schema) return undefined;
    try {
        return z.toJSONSchema(schema, {
            unrepresentable: "any",
            io: direction,
        }) as Schema;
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

const searchAliases: Record<string, string> = {
    "ledger.queryBills":
        "读取账单 查询账单 搜索账单 流水 明细 transactions list bills",
    "ledger.aggregateBills":
        "统计账单 汇总账单 消费趋势 支出分析 汇总 聚合 spending totals summarize",
    "ledger.getMetadata":
        "账本信息 分类 标签 成员 币种 categories tags currency ledger metadata",
    "ledger.listObjects": "账本对象 小组件 筛选器 对象 filters objects",
    "ledger.importBills":
        "添加账单 导入预览 批量录入 导入 import statement preview",
    "widgets.createWidget":
        "创建小组件 新建小组件 编辑器 安装预览 create widget editor preview",
    "widgets.modifyWidget": "更新小组件 删除小组件 update remove widget",
    "ledger.modifyBills":
        "修改账单 删除账单 新增账单 edit update create delete bills",
    "ledger.editMetadata": "修改账本分类 修改标签 update ledger categories",
    "context.getEnvironment":
        "当前页面 当前筛选 当前环境 page filters selected view",
    "context.getCurrentTime": "当前时间 日期 时区 time date timezone",
    "context.readReferences": "引用 选中的账单 references selection",
    "network.fetch": "联网 网络请求 网页 请求网址 HTTP website request proxy",
    "skills.list": "列出技能 查看技能 skills list",
    "skills.load": "读取技能 加载技能 skill instructions",
    "conversation.search":
        "搜索聊天记录 读取聊天历史 工具结果 会话记录 上传附件 previous results history attachments",
    "fs.list": "列出文件 查看文件 list files",
    "fs.read": "读取文件 打开文件 文本 read file",
    "fs.readBytes": "读取二进制 读取图片 binary image bytes",
    "fs.write": "保存文件 写入文件 创建文件 生成下载 write save export file",
    "fs.remove": "删除文件 remove delete file",
};

const compactPaths = [
    "context.getEnvironment",
    "ledger.queryBills",
    "ledger.aggregateBills",
    "ledger.getMetadata",
    "network.fetch",
    "conversation.search",
    "fs.write",
    "fs.read",
] as const;
const splitSearch = (value: string) =>
    value
        .normalize("NFKC")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
function queryTerms(query: string): string[] {
    return [
        ...new Set(
            splitSearch(query).flatMap((term) =>
                /\p{Script=Han}/u.test(term)
                    ? [
                          term,
                          ...[...segmenter.segment(term)]
                              .filter((item) => item.isWordLike)
                              .map((item) => item.segment),
                      ]
                    : [term],
            ),
        ),
    ];
}
function editDistance(a: string, b: string) {
    let row = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (const [index, char] of [...a].entries()) {
        const next = [index + 1];
        for (let column = 0; column < b.length; column++)
            next.push(
                Math.min(
                    row[column + 1] + 1,
                    next[column] + 1,
                    row[column] + Number(char !== b[column]),
                ),
            );
        row = next;
    }
    return row[b.length];
}

export function createCatalog(
    tools: Tool[],
    allowWrites: boolean,
    hasFiles = false,
    canAuthorize = true,
) {
    const methods = new Map<string, Tool>();
    for (const tool of tools) {
        if (["discover", "codemode", "playground"].includes(tool.name))
            continue;
        if (!tool.exposure?.code && !tool.codePath) continue;
        if (tool.codeApproval === "authorization" && !canAuthorize) continue;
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
                signature: (compact = false) => {
                    let input =
                        tool.inputJsonSchema ?? schemaFor(tool, "input");
                    const output =
                        tool.outputJsonSchema ?? schemaFor(tool, "output");
                    const paginated = ["query", "listLedgerObjects"].includes(
                        tool.name,
                    );
                    if (paginated && input) {
                        const properties = schemaObject(input.properties);
                        const limit = schemaObject(properties?.limit);
                        if (properties && limit) {
                            const { default: _, ...pageSize } = limit;
                            input = {
                                ...input,
                                required: Array.isArray(input.required)
                                    ? input.required.filter(
                                          (name) => name !== "limit",
                                      )
                                    : [],
                                properties: {
                                    ...properties,
                                    limit: {
                                        ...pageSize,
                                        description:
                                            "Omit to collect all matching pages. Supply a limit for an explicit page.",
                                    },
                                },
                            };
                        }
                    }
                    const parameters = input
                        ? `input: ${typeFrom(input, input, compact ? 0 : 8, !compact)}`
                        : "";
                    const result = typeFrom(
                        output,
                        output,
                        compact ? 1 : 8,
                        !compact,
                    );
                    const declaration = `${path}(${parameters}): Promise<${result}>`;
                    if (compact && path === "conversation.search")
                        return 'conversation.search({ mode: "search" | "read" | "attachment" | "inspectImage", ...options }): Promise<match page | text page | { file: File } | { answer: string }>';

                    if (compact)
                        return declaration.length <= 400
                            ? declaration
                            : parameters.length <= 350
                              ? `${path}(${parameters}): Promise<unknown>`
                              : `${path}(input: unknown): Promise<unknown>`;
                    const pagination = paginated
                        ? "Omitting limit collects all matching pages. Supply limit for an explicit page."
                        : "";
                    const approval =
                        tool.codeApproval === "authorization"
                            ? "May pause for host authorization."
                            : tool.codeApproval === "foreground"
                              ? "Opens a foreground review or editor. Check its result before reporting a change."
                              : tool.effect === "write" &&
                                  !tool.codeWithoutBatch
                                ? "Stages changes for host approval after execution. Inspect the change receipt."
                                : "";
                    return [
                        declaration,
                        tool.describe,
                        input && schemaNotes(input),
                        output && schemaNotes(output),
                        pagination,
                        approval,
                    ]
                        .filter(Boolean)
                        .join("\n");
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
                signature: (compact = false) =>
                    `${path}${fileMethods[path]}${compact ? "" : `\n${description}`}`,
            });
        }

    const groups = new Map<string, string[]>();
    for (const path of capabilities.keys()) {
        const [connector, method] = path.split(".");
        const names = groups.get(connector) ?? [];
        names.push(method);
        groups.set(connector, names);
    }
    const suggestionsFor = (value: string): string[] => {
        const [scope, method] = value.slice(0, 100).split(".");
        if (method) {
            const namespace = [...groups.keys()].find(
                (key) => key.toLowerCase() === scope,
            );
            if (namespace)
                return groups
                    .get(namespace)!
                    .map((name) => ({
                        name,
                        distance: editDistance(name.toLowerCase(), method),
                    }))
                    .sort(
                        (a, b) =>
                            a.distance - b.distance ||
                            a.name.localeCompare(b.name),
                    )
                    .slice(0, 5)
                    .map(({ name }) => `${namespace}.${name}`);
        }
        return [...groups.keys()]
            .map((name) => ({
                name,
                distance: editDistance(name.toLowerCase(), scope),
            }))
            .sort(
                (a, b) =>
                    a.distance - b.distance || a.name.localeCompare(b.name),
            )
            .slice(0, 5)
            .map(({ name }) => name);
    };
    return {
        methods,
        introduction() {
            const list = [...groups]
                .map(
                    ([namespace, names]) => `${namespace}: ${names.join(", ")}`,
                )
                .join("\n");
            const signatures = compactPaths.flatMap(
                (path) => capabilities.get(path)?.signature(true) ?? [],
            );
            const examples = [
                capabilities.has("ledger.getMetadata")
                    ? "async () => { const meta = await ledger.getMetadata(); return Object.keys(meta); }"
                    : "",
                capabilities.has("fs.write")
                    ? 'async () => { await fs.write("notes.txt", "hello"); return { saved: (await fs.read("notes.txt")) === "hello" }; }'
                    : "",
            ].filter(Boolean);
            return [
                "Put one JavaScript async function expression in code. It runs in an isolated Worker with fresh variables each call. Await every host operation and return a concise result. Use local names that differ from the namespace names.",
                "Use JavaScript built-ins and Worker APIs such as Date, Blob, Uint8Array, and TextEncoder. Feature-detect optional APIs such as OffscreenCanvas. The sandbox has no imports, Node.js APIs, page DOM, browser storage, or direct networking.",
                capabilities.has("network.fetch")
                    ? "Use network.fetch for network requests. The host may require approval."
                    : "",
                capabilities.has("conversation.search")
                    ? "Use conversation.search for chat messages, archived results and uploads. Process uploaded file bytes inside the script."
                    : "",
                'The tool message wraps execution as {"result":{"success":true,"result":...}} or {"result":{"success":false,"error":"..."}}. Use the error to correct the specific call and check any host change receipt before reporting a write. Do not replay committed writes.',
                "Available host namespaces and methods for this conversation:",
                list,
                signatures.length
                    ? `Selected signatures (JavaScript calls, types for reference):\n${signatures.join("\n")}`
                    : "",
                examples.length ? `Examples:\n${examples.join("\n")}` : "",
                'Built-in discovery: codemode.search("task") and codemode.describe("namespace.method"). Use the exact paths from this index or discovery.',
            ]
                .filter(Boolean)
                .join("\n\n");
        },
        search(query: unknown) {
            if (typeof query !== "string")
                throw new Error("Expected a search string");
            const normalized = query.normalize("NFKC").trim().toLowerCase();
            const terms = queryTerms(query);
            const matches = [...capabilities]
                .map(([path, tool]) => {
                    const lowerPath = path.toLowerCase();
                    const vocabulary =
                        `${path} ${splitSearch(path).join(" ")} ${tool.aliases} ${searchAliases[path] ?? ""}`.toLowerCase();
                    const description = tool.description.toLowerCase();
                    const score = !terms.length
                        ? 1
                        : (lowerPath === normalized
                              ? 1000
                              : lowerPath.startsWith(normalized)
                                ? 100
                                : 0) +
                          terms.reduce(
                              (total, term) =>
                                  total +
                                  (vocabulary.includes(term)
                                      ? term.length + 4
                                      : description.includes(term)
                                        ? 1
                                        : 0),
                              0,
                          );
                    const [connector, method] = path.split(".");
                    return {
                        path,
                        connector,
                        method,
                        kind: "method" as const,
                        description: tool.description,
                        score,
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
                ...(!matches.length ||
                (/^\w+\.\w+$/.test(normalized) &&
                    !matches.some(({ path }) =>
                        path.toLowerCase().startsWith(normalized),
                    ))
                    ? { suggestions: suggestionsFor(normalized) }
                    : {}),
            };
        },
        describe(target: unknown) {
            if (typeof target !== "string")
                throw new Error("Expected a capability path");
            const requested = target.normalize("NFKC").trim().toLowerCase();
            const selected = [...capabilities].filter(
                ([path]) =>
                    path.toLowerCase() === requested ||
                    path.toLowerCase().startsWith(requested + "."),
            );
            if (!selected.length)
                throw new Error(
                    `Unknown Code Mode capability: ${target}. Available candidates: ${suggestionsFor(requested).join(", ") || "none"}.`,
                );
            const types = selected
                .map(([, entry]) => entry.signature())
                .join("\n\n");
            const exact = selected.find(
                ([path]) => path.toLowerCase() === requested,
            );
            const method = exact?.[1];
            return {
                path: exact?.[0] ?? selected[0][0].split(".")[0],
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
