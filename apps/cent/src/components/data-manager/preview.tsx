import * as Popover from "@radix-ui/react-popover";
import { useVirtualizer } from "@tanstack/react-virtual";
import { isEqual } from "lodash-es";
import { useEffect, useMemo, useRef, useState } from "react";
import { DefaultCurrencyId } from "@/api/currency/currencies";
import { useCreators } from "@/hooks/use-creator";
import PopupLayout from "@/layouts/popup-layout";
import { useIntl } from "@/locale";
import { serializeLedgerMetadata } from "@/store/ledger";
import { base64ToFile } from "@/utils/file";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Label } from "../ui/label";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Switch } from "../ui/switch";
import {
    getImportUsers,
    type ImportData,
    type ImportOptions,
    type ImportSnapshot,
    type ImportTarget,
    prepareImport,
} from "./import-data";
import { readImportSnapshot, writeImport } from "./import-store";
import { buildMergedResolvers, PreviewBillItem } from "./preview-bill-item";

export type PreviewInput = {
    data: ImportData;
    target: ImportTarget;
    deduplicateBy?: ImportOptions["deduplicateBy"];
    sourceCurrency?: string;
};

async function prepareImages(data: ImportData): Promise<ImportData> {
    const items = await Promise.all(
        data.items.map(async (bill) => {
            if (
                !bill.images?.some(
                    (image) =>
                        typeof image === "string" && image.startsWith("data:"),
                )
            )
                return bill;
            const images = await Promise.all(
                bill.images.map((image) =>
                    typeof image === "string" && image.startsWith("data:")
                        ? base64ToFile(image)
                        : image,
                ),
            );
            return { ...bill, images };
        }),
    );
    return { ...data, items };
}

function changedRecords(previous: ImportSnapshot, current: ImportSnapshot) {
    const versions = (
        rows: ImportSnapshot["bills"] | ImportSnapshot["zenPosts"],
    ) => new Map(rows.map((item) => [item.id, item.__update_at]));
    return (
        !isEqual(versions(previous.bills), versions(current.bills)) ||
        !isEqual(versions(previous.zenPosts), versions(current.zenPosts))
    );
}

export function PreviewForm({
    edit,
    onCancel,
    onConfirm,
}: {
    edit?: PreviewInput;
    onCancel?: () => void;
    onConfirm?: (count: number) => void;
}) {
    return (
        edit && (
            <ImportPreview
                {...edit}
                onCancel={onCancel}
                onConfirm={onConfirm}
            />
        )
    );
}

function ImportPreview({
    data,
    target,
    deduplicateBy,
    sourceCurrency,
    onCancel,
    onConfirm,
}: PreviewInput & {
    onCancel?: () => void;
    onConfirm?: (count: number) => void;
}) {
    const t = useIntl();
    const creators = useCreators();
    const users = useMemo(() => getImportUsers(data, target), [data, target]);
    const names = useMemo(
        () =>
            new Map([
                ...creators.map(({ id, name }) => [String(id), name] as const),
                ...(data.users ?? []).map(
                    ({ id, name }) => [String(id), name] as const,
                ),
            ]),
        [creators, data.users],
    );
    const [selected, setSelected] = useState(
        () => new Set(users.map(({ id }) => id)),
    );
    const [strategy, setStrategy] =
        useState<ImportOptions["strategy"]>("append");
    const [asMine, setAsMine] = useState(true);
    const [source, setSource] = useState<ImportData>();
    const [snapshot, setSnapshot] = useState<ImportSnapshot>();
    const [error, setError] = useState<string>();
    const [saving, setSaving] = useState(false);
    const writing = useRef(false);
    const loading = !source || !snapshot;

    useEffect(() => {
        let active = true;
        void Promise.all([
            prepareImages(data),
            readImportSnapshot(target, data.zenPosts !== undefined),
        ])
            .then(([prepared, existing]) => {
                if (!active) return;
                setSource(prepared);
                setSnapshot(existing);
            })
            .catch((reason: unknown) => {
                if (active)
                    setError(String((reason as Error).message ?? reason));
            });
        return () => {
            active = false;
        };
    }, [data, target]);

    const incompatibleCurrency = Boolean(
        snapshot &&
            sourceCurrency &&
            sourceCurrency !==
                (snapshot.meta.baseCurrency ?? DefaultCurrencyId),
    );
    const options = useMemo(
        () => ({ selected, asMine, strategy, deduplicateBy }),
        [selected, asMine, strategy, deduplicateBy],
    );
    const prepared = useMemo(
        () =>
            source && snapshot
                ? prepareImport(source, target, options, snapshot)
                : undefined,
        [source, target, options, snapshot],
    );
    const previewBills = prepared?.bills ?? [];
    const resolvers = useMemo(
        () =>
            buildMergedResolvers({
                meta: prepared?.meta,
                asMine,
                names,
                meLabel: t("me"),
                unknownLabel: t("unknown-user"),
                t,
            }),
        [prepared?.meta, asMine, names, t],
    );

    const confirm = async () => {
        if (
            !prepared ||
            !source ||
            !snapshot ||
            incompatibleCurrency ||
            writing.current
        )
            return;
        writing.current = true;
        setSaving(true);
        setError(undefined);
        try {
            const count = await serializeLedgerMetadata(
                target.bookId,
                async () => {
                    const current = await readImportSnapshot(
                        target,
                        source.zenPosts !== undefined,
                    );
                    if (
                        sourceCurrency &&
                        sourceCurrency !==
                            (current.meta.baseCurrency ?? DefaultCurrencyId)
                    ) {
                        setSnapshot(current);
                        return undefined;
                    }
                    const next = prepareImport(
                        source,
                        target,
                        options,
                        current,
                    );
                    const overlap = strategy === "overlap";
                    if (
                        !isEqual(prepared, next) ||
                        (overlap &&
                            (changedRecords(snapshot, current) ||
                                !isEqual(snapshot.meta, current.meta)))
                    ) {
                        setSnapshot(current);
                        setError(t("import-preview-changed"));
                        return undefined;
                    }
                    await writeImport(target, next, current, overlap);
                    return next.bills.length;
                },
            );
            if (count !== undefined) onConfirm?.(count);
        } catch (reason) {
            setError(String((reason as Error).message ?? reason));
        } finally {
            writing.current = false;
            setSaving(false);
        }
    };

    const listRef = useRef<HTMLDivElement>(null);
    const rowVirtualizer = useVirtualizer({
        count: previewBills.length,
        getScrollElement: () => listRef.current,
        getItemKey: (index) => previewBills[index].id,
        estimateSize: () => 72,
        overscan: 5,
    });
    const all = selected.size === users.length;

    return (
        <PopupLayout
            title={t("import-preview")}
            onBack={saving ? undefined : onCancel}
            className="h-full overflow-hidden rounded-md"
            right={
                <Button
                    disabled={
                        loading ||
                        incompatibleCurrency ||
                        saving ||
                        (users.length > 0 && selected.size === 0)
                    }
                    onClick={confirm}
                >
                    {saving && (
                        <i className="icon-[mdi--loading] animate-spin" />
                    )}
                    {t("confirm")}
                </Button>
            }
        >
            <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
                <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
                    <RadioGroup
                        aria-label={t("import-strategy")}
                        value={strategy}
                        disabled={saving}
                        className="flex gap-3"
                        onValueChange={(value) =>
                            setStrategy(
                                value === "overlap" ? "overlap" : "append",
                            )
                        }
                    >
                        <Label className="flex gap-2">
                            <RadioGroupItem value="append" />
                            {t("strategy-add")}
                        </Label>
                        <Label className="flex gap-2">
                            <RadioGroupItem value="overlap" />
                            {t("strategy-overlap")}
                        </Label>
                    </RadioGroup>
                    {users.length > 1 && (
                        <Popover.Root>
                            <Popover.Trigger asChild>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={saving}
                                >
                                    {t("import-users-selected", {
                                        n: selected.size,
                                        total: users.length,
                                    })}
                                    <i
                                        className="icon-[mdi--chevron-down]"
                                        aria-hidden="true"
                                    />
                                </Button>
                            </Popover.Trigger>
                            <Popover.Content
                                align="start"
                                sideOffset={4}
                                aria-label={t("import-users")}
                                className="z-10 max-h-[min(18rem,var(--radix-popover-content-available-height))] min-w-52 max-w-[85vw] overflow-y-auto rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
                            >
                                <Label className="flex cursor-pointer gap-2 px-2 py-2">
                                    <Checkbox
                                        checked={
                                            all ||
                                            (selected.size > 0
                                                ? "indeterminate"
                                                : false)
                                        }
                                        onCheckedChange={(checked) =>
                                            setSelected(
                                                new Set(
                                                    checked
                                                        ? users.map(
                                                              ({ id }) => id,
                                                          )
                                                        : [],
                                                ),
                                            )
                                        }
                                    />
                                    {t("import-select-all-users")}
                                </Label>
                                {users.map(({ id, bills }) => (
                                    <Label
                                        key={id}
                                        className="flex cursor-pointer gap-2 px-2 py-2"
                                    >
                                        <Checkbox
                                            checked={selected.has(id)}
                                            onCheckedChange={(checked) =>
                                                setSelected((previous) => {
                                                    const next = new Set(
                                                        previous,
                                                    );
                                                    if (checked) next.add(id);
                                                    else next.delete(id);
                                                    return next;
                                                })
                                            }
                                        />
                                        <span className="break-all">
                                            {names.get(id) || id} ({bills})
                                        </span>
                                    </Label>
                                ))}
                            </Popover.Content>
                        </Popover.Root>
                    )}
                </div>
                <Label className="flex shrink-0 items-center justify-between gap-3">
                    {t("put-ledgers-on-me")}
                    <Switch
                        checked={asMine}
                        onCheckedChange={setAsMine}
                        disabled={saving}
                    />
                </Label>
                {prepared && (
                    <div className="shrink-0 space-y-1 text-sm">
                        <p
                            className={
                                strategy === "overlap"
                                    ? "text-destructive"
                                    : undefined
                            }
                        >
                            {t(
                                strategy === "overlap"
                                    ? "overlap-preview-description"
                                    : "append-preview-description",
                                { n: previewBills.length },
                            )}
                        </p>
                        {prepared.personalCount > 0 && (
                            <p>
                                {t("import-personal-preview", {
                                    n: prepared.personalCount,
                                })}
                            </p>
                        )}
                        {prepared.zenPosts !== undefined && (
                            <p>
                                {t("zen-import-preview", {
                                    n: prepared.zenPosts.length,
                                })}
                            </p>
                        )}
                    </div>
                )}
                {incompatibleCurrency && (
                    <p
                        role="alert"
                        className="shrink-0 text-sm text-destructive"
                    >
                        {t("bank-import-cny-ledger")}
                    </p>
                )}
                {error && (
                    <p
                        role="alert"
                        className="shrink-0 text-sm text-destructive"
                    >
                        {error}
                    </p>
                )}
                {loading && !error && (
                    <i className="icon-[mdi--loading] animate-spin" />
                )}
                <div
                    ref={listRef}
                    className="min-h-0 flex-1 overflow-auto rounded-md border divide-y"
                >
                    <div
                        style={{
                            height: rowVirtualizer.getTotalSize(),
                            position: "relative",
                        }}
                    >
                        {rowVirtualizer.getVirtualItems().map((row) => (
                            <div
                                key={row.key}
                                data-index={row.index}
                                ref={rowVirtualizer.measureElement}
                                style={{
                                    position: "absolute",
                                    top: row.start,
                                    left: 0,
                                    width: "100%",
                                }}
                            >
                                <PreviewBillItem
                                    bill={previewBills[row.index]}
                                    resolvers={resolvers}
                                    showTime
                                    showAssets
                                    className="w-full"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </PopupLayout>
    );
}
