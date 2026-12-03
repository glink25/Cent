import { runSafe } from "@glink25/agent-core/sandbox/safe";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useCopyToClipboard, useLocalStorage } from "react-use";
import { toast } from "sonner";
import PopupLayout from "@/layouts/popup-layout";
import { BillCategories } from "@/ledger/category";
import type { ExportedJSON } from "@/ledger/type";
import { t, useIntl } from "@/locale";
import { measure } from "@/measurement";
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
import { promptText } from "./llm-prompt";
import { importFromPreviewResult, showImportPreview } from "./preview-form";

const builtinTransformers = {
    alipay: () => import("./schemas/alipay.js?raw"),
    wechat: () => import("./schemas/wechat.js?raw"),
};

type ImportTransformer = {
    id: string;
    label?: ReactNode;
    transformerCode: string;
};

const getDefaultTransformers = () => [
    {
        label: t("alipay-import-transformer"),
        id: "alipay",
        transformerCode: "",
    },
    {
        label: t("wechat-import-transformer"),
        id: "wechat",
        transformerCode: "",
    },
];

const CUSTOM_TRANSFORMERS_KEY = "custom-import-transformers";

export function SmartImport({ onCancel }: { onCancel?: () => void }) {
    const t = useIntl();

    const [selected, setSelected] = useState(
        () => getDefaultTransformers()[0].id,
    );
    const DefaultTransformers = useMemo(() => getDefaultTransformers(), []);
    const [customTransformers, setCustomTransformers] = useLocalStorage(
        CUSTOM_TRANSFORMERS_KEY,
        [] as ImportTransformer[],
    );
    const AllTransformers = useMemo(
        () => [...DefaultTransformers, ...customTransformers!],
        [customTransformers, DefaultTransformers],
    );

    const selectedTransformer = AllTransformers.find((v) => v.id === selected);
    const isDefaultTransformer = Boolean(
        DefaultTransformers.find((v) => v.id === selected),
    );
    const updateTransformerCode = (code: string) => {
        setCustomTransformers(() => {
            const prev = customTransformers;
            const newValue = code;
            const item = prev?.find((v) => v.id === selected);
            if (!item) {
                return prev;
            }
            item.transformerCode = newValue;
            return [...(prev ?? [])];
        });
    };

    const toEditName = async () => {
        const name = (await modal.prompt({
            title: t("please-enter-a-new-schema-name"),
            input: { type: "text" },
        })) as string;
        if (!name) {
            return;
        }
        setCustomTransformers(() => {
            const prev = customTransformers;
            const newValue = name;
            const item = prev?.find((v) => v.id === selected);
            if (!item) {
                return prev;
            }
            item.id = newValue;
            Promise.resolve().then(() => {
                setSelected(item.id);
            });
            return [...(prev ?? [])];
        });
    };

    const [file, setFile] = useState<File>();
    const [errorInfo, setErrorInfo] = useState<string>();
    const [, copy] = useCopyToClipboard();
    const [loading, setLoading] = useState(false);
    const execution = useRef<AbortController>(undefined);
    useEffect(() => () => execution.current?.abort(), []);

    const toImport = async () => {
        if (
            execution.current ||
            !selectedTransformer ||
            (!isDefaultTransformer && !selectedTransformer.transformerCode) ||
            !file
        ) {
            return;
        }
        const controller = new AbortController();
        execution.current = controller;
        setLoading(true);
        setErrorInfo(undefined);
        const data = await (async () => {
            try {
                const source = isDefaultTransformer
                    ? (
                          await Promise.all([
                              import("./schemas/statement.js?raw"),
                              builtinTransformers[
                                  selected as keyof typeof builtinTransformers
                              ](),
                          ])
                      )
                          .map((module) => module.default)
                          .join("\n")
                    : selectedTransformer.transformerCode;
                const parser = isDefaultTransformer
                    ? selected === "alipay" || /\.csv$/i.test(file.name)
                        ? "csv"
                        : "xlsx"
                    : "custom";
                const result = await runCode(
                    source,
                    file,
                    controller.signal,
                    parser,
                );
                return checkJSON(result);
            } catch (error) {
                if (controller.signal.aborted) return;
                const errorInfo =
                    (error as Error).message ?? JSON.stringify(error);
                setErrorInfo(errorInfo);
                toast.error(errorInfo);
                return undefined;
            } finally {
                execution.current = undefined;
                if (!controller.signal.aborted) setLoading(false);
            }
        })();
        if (!data || controller.signal.aborted) {
            return;
        }
        const res = await showImportPreview({
            bills: data.items,
            meta: data.meta,
        });
        if (!res) {
            return;
        }
        if (res.strategy === "overlap") {
            // 智能导入时，需要
        }
        await importFromPreviewResult(res);
        if (res.bills.length > 0) {
            measure("bill_created", {
                source: "import",
                item_count: res.bills.length,
            });
        }
        onCancel?.();
    };
    return (
        <PopupLayout
            title={t("smart-import")}
            onBack={onCancel}
            className="h-full overflow-hidden"
            right={
                <Button
                    disabled={loading}
                    onClick={() => {
                        setCustomTransformers(() => {
                            const prev = customTransformers;
                            const id = `${t("custom-import-transformer-name")}${(prev?.length ?? 0) + 1}`;
                            Promise.resolve().then(() => {
                                setSelected(id);
                            });
                            return [
                                ...(prev ?? []),
                                {
                                    id,
                                    transformerCode: "",
                                },
                            ];
                        });
                    }}
                >
                    {t("add-new-scheme")}
                </Button>
            }
        >
            <div className="flex gap-3 flex-col flex-1 p-4 overflow-y-auto px-4">
                <div className="flex gap-2 items-center">
                    <span className="flex-shrink-0">{t("select-scheme")}:</span>
                    <Select value={selected} onValueChange={setSelected}>
                        <SelectTrigger>
                            <SelectValue className="w-[180px]"></SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {AllTransformers.map(({ id, label }) => (
                                <SelectItem key={id} value={id}>
                                    {label ?? id}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {!isDefaultTransformer && (
                        <Button variant="secondary" onClick={toEditName}>
                            {t("rename-scheme")}
                        </Button>
                    )}
                </div>
                <div className="flex gap-2 items-center">
                    <span className="flex-shrink-0">{t("bill-file")}:</span>
                    <Input
                        type="file"
                        onChange={(e) => {
                            const file = e.currentTarget.files?.item(0);
                            if (file) {
                                setFile(file);
                            }
                        }}
                    />
                </div>
                {!isDefaultTransformer && (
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
                                value={selectedTransformer?.transformerCode}
                                onChange={(e) => {
                                    const newValue = e.currentTarget.value;
                                    updateTransformerCode(newValue);
                                }}
                            ></textarea>
                            <div className="flex flex-col gap-2">
                                <Button
                                    variant="secondary"
                                    onClick={async () => {
                                        const { text } = await readClipboard();
                                        if (text !== null) {
                                            updateTransformerCode(text);
                                        }
                                    }}
                                >
                                    {t("paste")}
                                </Button>
                                <Button
                                    variant="destructive"
                                    onClick={() => updateTransformerCode("")}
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
    parser: "csv" | "xlsx" | "custom",
) {
    const papa = import("papaparse/papaparse.min.js?raw");
    const xlsx =
        parser === "csv"
            ? undefined
            : parser === "xlsx"
              ? import("xlsx/dist/xlsx.mini.min.js?raw")
              : import("xlsx/dist/xlsx.full.min.js?raw");
    const libraries = [
        {
            source: `(function(){${(await papa).default}\n}).call(globalThis);`,
            global: "Papa",
        },
    ];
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

const checkJSON = (v: unknown) => {
    if (!v || typeof v !== "object") {
        throw new Error("result is not an object");
    }
    if (!Array.isArray((v as any)["items"])) {
        throw new Error("the value of key 'items' in result is not an array");
    }
    if ((v as ExportedJSON).items.length === 0) {
        throw new Error("the array value of key 'items's length is 0");
    }
    return v as ExportedJSON;
};
