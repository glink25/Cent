import { runSafe } from "@glink25/agent-core/sandbox/safe";
import { useEffect, useRef, useState } from "react";
import { useCopyToClipboard, useLocalStorage } from "react-use";
import { toast } from "sonner";
import PopupLayout from "@/layouts/popup-layout";
import { BillCategories } from "@/ledger/category";
import { useIntl } from "@/locale";
import { readClipboard } from "@/utils/clipboard";
import modal from "../modal";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "../ui/select";
import { readImportData } from "./import-data";
import { getImportTarget } from "./import-store";
import { promptText } from "./llm-prompt";
import { previewImport } from "./preview-form";

const builtinTransformers = {
    alipay: {
        label: "alipay-import-transformer",
        load: () => import("./schemas/alipay.js?raw"),
    },
    wechat: {
        label: "wechat-import-transformer",
        load: () => import("./schemas/wechat.js?raw"),
    },
    oncent: {
        label: "import-from-oncent-github-io",
        load: () => import("./schemas/oncent.js?raw"),
    },
    ccb: {
        label: "ccb-import-transformer",
        load: () => import("./schemas/ccb.js?raw"),
    },
    cmb: {
        label: "cmb-import-transformer",
        load: () => import("./schemas/cmb.js?raw"),
    },
};

type ImportTransformer = { id: string; transformerCode: string };

const CUSTOM_TRANSFORMERS_KEY = "custom-import-transformers";

export function SmartImport({
    onCancel,
    onConfirm,
}: {
    onCancel?: () => void;
    onConfirm?: (completed: boolean) => void;
}) {
    const t = useIntl();
    const [selected, setSelected] = useState("alipay");
    const [storedTransformers, setCustomTransformers] = useLocalStorage(
        CUSTOM_TRANSFORMERS_KEY,
        [] as ImportTransformer[],
    );
    const customTransformers = storedTransformers ?? [];
    const preset = Object.hasOwn(builtinTransformers, selected)
        ? builtinTransformers[selected as keyof typeof builtinTransformers]
        : undefined;
    const customIndex = Number(selected.slice("custom:".length));
    const custom = preset ? undefined : customTransformers[customIndex];

    const updateTransformer = (patch: Partial<ImportTransformer>) => {
        setCustomTransformers(
            customTransformers.map((entry, index) =>
                index === customIndex ? { ...entry, ...patch } : entry,
            ),
        );
    };

    const toEditName = async () => {
        const name = (await modal.prompt({
            title: t("please-enter-a-new-schema-name"),
            input: { type: "text" },
        })) as string;
        if (name) updateTransformer({ id: name });
    };

    const isBank = selected === "ccb" || selected === "cmb";
    const acceptedFiles =
        selected === "ccb"
            ? ".csv,.xls,.xlsx"
            : selected === "cmb"
              ? ".csv"
              : selected === "oncent"
                ? ".json,application/json"
                : undefined;

    const [file, setFile] = useState<File>();
    const [errorInfo, setErrorInfo] = useState<string>();
    const [, copy] = useCopyToClipboard();
    const [loading, setLoading] = useState(false);
    const execution = useRef<AbortController>(undefined);
    useEffect(() => () => execution.current?.abort(), []);

    const toImport = async () => {
        const customCode = custom?.transformerCode ?? "";
        const target = getImportTarget();
        if (execution.current || !file || !target || (!preset && !customCode))
            return;
        const controller = new AbortController();
        execution.current = controller;
        setLoading(true);
        setErrorInfo(undefined);
        try {
            if (
                isBank &&
                !acceptedFiles
                    ?.split(",")
                    .some((extension) =>
                        file.name.toLowerCase().endsWith(extension),
                    )
            )
                throw new Error(
                    t("bank-import-invalid-format", { formats: acceptedFiles }),
                );
            const isCsv =
                selected === "alipay" ||
                selected === "cmb" ||
                /\.csv$/i.test(file.name);
            const parser =
                selected === "oncent"
                    ? "json"
                    : !preset
                      ? "custom"
                      : isCsv
                        ? "csv"
                        : selected === "ccb" && /\.xls$/i.test(file.name)
                          ? "xls"
                          : "xlsx";
            let source = preset ? (await preset.load()).default : customCode;
            if (parser === "csv") {
                const helpers = await import("./schemas/statement.js?raw");
                source = `${helpers.default}\n${source}`;
            }
            if (isBank) {
                const helpers = await import("./schemas/bank-statement.js?raw");
                source = `${helpers.default}\n${source}`;
            } else if (parser === "xlsx") {
                const helpers = await import("./schemas/statement.js?raw");
                source = `${helpers.default}\n${source}`;
            }
            const result = await runCode(
                source,
                file,
                controller.signal,
                parser,
            );
            const data = readImportData(result);
            if (
                !data.items.length &&
                !data.zenPosts?.length &&
                !Object.keys(data.meta?.personal ?? {}).length
            )
                throw new Error(t("import-no-data"));
            if (
                !controller.signal.aborted &&
                (await previewImport(
                    data,
                    target,
                    isBank
                        ? { deduplicateBy: "id", sourceCurrency: "CNY" }
                        : undefined,
                ))
            )
                onConfirm?.(true);
        } catch (error) {
            if (!controller.signal.aborted) {
                const message = String((error as Error).message ?? error);
                setErrorInfo(message);
                toast.error(message);
            }
        } finally {
            execution.current = undefined;
            if (!controller.signal.aborted) setLoading(false);
        }
    };
    return (
        <PopupLayout
            title={t("import-from-other-platforms")}
            onBack={onCancel}
            className="h-full overflow-hidden"
            right={
                <Button
                    disabled={loading}
                    onClick={() => {
                        const index = customTransformers.length;
                        setCustomTransformers([
                            ...customTransformers,
                            {
                                id: `${t("custom-import-transformer-name")}${index + 1}`,
                                transformerCode: "",
                            },
                        ]);
                        setSelected(`custom:${index}`);
                    }}
                >
                    {t("add-new-scheme")}
                </Button>
            }
        >
            <div className="flex gap-3 flex-col flex-1 p-4 overflow-y-auto px-4">
                <div className="flex gap-2 items-center">
                    <span className="flex-shrink-0">{t("select-scheme")}:</span>
                    <Select
                        value={selected}
                        onValueChange={setSelected}
                        disabled={loading}
                    >
                        <SelectTrigger className="min-w-0 flex-1">
                            <SelectValue className="min-w-0" />
                        </SelectTrigger>
                        <SelectContent>
                            {Object.entries(builtinTransformers).map(
                                ([id, entry]) => (
                                    <SelectItem key={id} value={id}>
                                        {t(entry.label)}
                                    </SelectItem>
                                ),
                            )}
                            {customTransformers.map(({ id }, index) => (
                                <SelectItem
                                    key={index}
                                    value={`custom:${index}`}
                                >
                                    {id}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {!preset && (
                        <Button
                            variant="secondary"
                            disabled={loading}
                            onClick={toEditName}
                        >
                            {t("rename-scheme")}
                        </Button>
                    )}
                </div>
                <div className="flex gap-2 items-center">
                    <span className="flex-shrink-0">{t("bill-file")}:</span>
                    <Input
                        type="file"
                        accept={acceptedFiles}
                        disabled={loading}
                        onChange={(e) => {
                            const file = e.currentTarget.files?.item(0);
                            if (file) {
                                setFile(file);
                            }
                        }}
                    />
                </div>
                {selected === "cmb" && (
                    <p className="text-xs opacity-70">
                        {t("cmb-import-format-hint")}
                    </p>
                )}
                {!preset && (
                    <div className="flex flex-col gap-2">
                        <div className="text-xs opacity-60">
                            {t("step1-prompt-copy")}
                        </div>
                        <div className="flex gap-2">
                            <div className="flex-1 rounded-md border p-1 h-9 text-xs break-all opacity-40 overflow-y-auto">
                                {promptText}
                            </div>
                            <Button
                                variant="secondary"
                                onClick={async () => {
                                    await copy(promptText);
                                    toast.success(t("copy-success"));
                                }}
                            >
                                {t("copy-prompt")}
                            </Button>
                        </div>
                        <div className="text-xs opacity-60">
                            {t("step2-code-paste")}
                        </div>
                        <div className="flex gap-2">
                            <textarea
                                placeholder={t("placeholder-paste-code")}
                                className="w-full border rounded-md p-1 h-20 resize-none text-sm"
                                value={custom?.transformerCode ?? ""}
                                onChange={(e) => {
                                    const newValue = e.currentTarget.value;
                                    updateTransformer({
                                        transformerCode: newValue,
                                    });
                                }}
                            ></textarea>
                            <div className="flex flex-col gap-2">
                                <Button
                                    variant="secondary"
                                    onClick={async () => {
                                        const { text } = await readClipboard();
                                        if (text !== null) {
                                            updateTransformer({
                                                transformerCode: text,
                                            });
                                        }
                                    }}
                                >
                                    {t("paste")}
                                </Button>
                                <Button
                                    variant="destructive"
                                    onClick={() =>
                                        updateTransformer({
                                            transformerCode: "",
                                        })
                                    }
                                >
                                    {t("clear")}
                                </Button>
                            </div>
                        </div>
                        <div className="text-xs opacity-60">
                            {t("step3-import-finish")}
                        </div>
                        {errorInfo && (
                            <div className="flex gap-2">
                                <div className="flex-1 rounded-md border p-1 h-9 text-xs text-red-500 select-auto overflow-x-auto">
                                    {errorInfo}
                                </div>
                                <Button
                                    variant="secondary"
                                    onClick={async () => {
                                        await copy(errorInfo);
                                        toast.success(t("copy-success"));
                                    }}
                                >
                                    {t("copy-error-info")}
                                </Button>
                            </div>
                        )}
                    </div>
                )}
                {preset && errorInfo && (
                    <p role="alert" className="text-sm text-destructive">
                        {errorInfo}
                    </p>
                )}
            </div>
            <div className="flex-shrink-0 px-4 pb-4 flex justify-end">
                <Button onClick={toImport} disabled={loading || !file}>
                    {loading && (
                        <i className="icon-[mdi--loading] animate-spin"></i>
                    )}
                    {t("import")}
                </Button>
            </div>
        </PopupLayout>
    );
}

async function runCode(
    code: string,
    file: File,
    signal: AbortSignal,
    parser: "csv" | "xls" | "xlsx" | "custom" | "json",
) {
    const papa =
        parser === "json" || parser === "xls" || parser === "xlsx"
            ? undefined
            : import("papaparse/papaparse.min.js?raw");
    const xlsx =
        parser === "csv" || parser === "json"
            ? undefined
            : parser === "xlsx"
              ? import("xlsx/dist/xlsx.mini.min.js?raw")
              : import("xlsx/dist/xlsx.full.min.js?raw");
    const libraries: { source: string; global: string }[] = [];
    if (papa)
        libraries.push({
            source: `(function(){${(await papa).default}\n}).call(globalThis);`,
            global: "Papa",
        });
    if (xlsx)
        libraries.push({
            source: `(function(){${(await xlsx).default}\n globalThis.XLSX = XLSX; }).call(globalThis);`,
            global: "XLSX",
        });
    const result = await runSafe({
        code: `${code.trim()}\nexport default (file, DefaultCategories) => transform(file, {
            Papa: globalThis.Papa,
            XLSX: globalThis.XLSX,
            DefaultCategories,
        });`,
        args: [file, BillCategories],
        libraries,
        timeout: 30_000,
        signal,
    });
    if (
        result &&
        typeof result === "object" &&
        "error" in result &&
        result.error
    ) {
        throw new Error(
            "message" in result ? String(result.message) : "Conversion failed",
        );
    }
    return result;
}
