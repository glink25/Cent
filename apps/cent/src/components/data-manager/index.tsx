import { toast } from "sonner";
import PopupLayout from "@/layouts/popup-layout";
import { useIntl } from "@/locale";
import { useBookStore } from "@/store/book";
import { useLedgerStore } from "@/store/ledger";
import { cn } from "@/utils";
import { download } from "@/utils/download";
import createConfirmProvider from "../confirm";
import { isCancelError } from "../confirm/state";
import { FORMAT_BACKUP, showFilePicker } from "../file-picker";
import modal from "../modal";
import { Button } from "../ui/button";
import { prepareExportFile, processImportFile } from "./exportable";
import { readImportData } from "./import-data";
import { getImportTarget, writeImport } from "./import-store";
import { previewImport } from "./preview-form";
import { SmartImport } from "./smart-import";

function PlatformImportTitle() {
    return useIntl()("import-from-other-platforms");
}

const [SmartImportProvider, showSmartImport] = createConfirmProvider(
    SmartImport,
    {
        dialogTitle: <PlatformImportTitle />,
        contentClassName:
            "h-full w-full max-h-full max-w-full rounded-none sm:rounded-md sm:max-h-[min(520px,calc(100vh-32px))] sm:w-[90vw] sm:max-w-[500px]",
    },
);

const betaClassName = `relative after:content-['beta'] after:rounded after:bg-yellow-400 after:px-[2px] after:text-[8px] after:block after:absolute after:top-0 after:right-0 after:translate-x-[calc(100%+4px)]`;

function Form({ onCancel }: { onCancel?: () => void }) {
    const t = useIntl();
    const toImport = async () => {
        const target = getImportTarget();
        if (!target) return;
        const [jsonFile] = await showFilePicker({ accept: FORMAT_BACKUP });
        const [stopLoading] = modal.loading();
        try {
            const data = await processImportFile(jsonFile).finally(stopLoading);
            await previewImport(readImportData(data), target);
        } catch (error) {
            toast.error(`${t("import-failed")}: ${(error as Error).message}`);
        }
    };

    const toExport = async () => {
        const bookId = useBookStore.getState().currentBookId;
        if (!bookId) {
            return;
        }
        const controller = new AbortController();
        const [stopLoading] = modal.loading({
            onCancel: () => controller.abort(),
        });
        try {
            const { blob, ext } = await prepareExportFile(
                bookId,
                controller.signal,
                useLedgerStore
                    .getState()
                    .infos?.creators?.map(({ id, name }) => ({ id, name })),
            );
            await download(
                blob,
                `cent-backup-${bookId.replace("/", "-")}-${new Date().toISOString()}.${ext}`,
            );
        } catch (e) {
            if (!controller.signal.aborted) {
                throw e;
            }
        } finally {
            stopLoading();
        }
    };

    const toShrinkData = async () => {
        await modal.prompt({ title: t("bill-compression-tip") });

        const isSynced = useLedgerStore.getState().sync === "success";
        if (!isSynced) {
            toast.warning(t("wait-synced-tip"));
            return;
        }
        const target = getImportTarget();
        if (!target) return;
        const bills = await useLedgerStore.getState().refreshBillList();
        const meta = useLedgerStore.getState().infos?.meta ?? {};
        await writeImport(
            target,
            { bills, meta, zenPosts: undefined },
            { bills, meta, zenPosts: [] },
            true,
        );
    };
    return (
        <PopupLayout
            title={<div className="">{t("data-manager")}</div>}
            onBack={onCancel}
            className="h-full overflow-hidden"
        >
            <div className="w-full h-[450px] flex flex-col justify-center items-center rounded">
                <div className="flex-1 flex flex-col w-full gap-2 h-full overflow-hidden">
                    <div className="px-4 opacity-60 text-sm">{t("backup")}</div>
                    <div className="flex flex-col px-4 gap-2">
                        <Button
                            variant="outline"
                            className="py-4"
                            onClick={toImport}
                        >
                            {t("data-import")}
                        </Button>
                        <Button
                            variant="outline"
                            className="py-4"
                            onClick={toExport}
                        >
                            {t("data-export")}
                        </Button>
                    </div>
                    <div className="px-4 opacity-60 text-sm">{t("others")}</div>
                    <div className="flex flex-col px-4 gap-2">
                        <Button
                            variant="outline"
                            className={cn(
                                betaClassName,
                                "py-4 after:translate-x-[calc(50%-4px)] after:translate-y-[-4px]",
                            )}
                            onClick={() => {
                                void showSmartImport().catch(
                                    (error: unknown) => {
                                        if (!isCancelError(error))
                                            toast.error(
                                                `${t("import-failed")}: ${String(error)}`,
                                            );
                                    },
                                );
                            }}
                        >
                            {t("import-from-other-platforms")}
                        </Button>
                    </div>
                    <div className="flex flex-col px-4 gap-2">
                        <Button
                            variant="outline"
                            className={cn(
                                betaClassName,
                                "py-4 after:translate-x-[calc(50%-4px)] after:translate-y-[-4px]",
                            )}
                            onClick={toShrinkData}
                        >
                            {t("bill-compression")}
                        </Button>
                    </div>
                </div>
            </div>
            <SmartImportProvider />
        </PopupLayout>
    );
}

const [DataManagerProvider, showDataManager] = createConfirmProvider(Form, {
    dialogTitle: "data-manager",
    dialogModalClose: true,
    contentClassName:
        "h-full w-full max-h-full max-w-full rounded-none sm:rounded-md sm:max-h-[min(520px,calc(100vh-32px))] sm:w-[90vw] sm:max-w-[500px]",
});

export default function DataManagerSettingsItem() {
    const t = useIntl();
    return (
        <div className="lab">
            <Button
                onClick={() => {
                    showDataManager();
                }}
                variant="ghost"
                className="w-full py-4 rounded-none h-auto"
            >
                <div className="w-full px-4 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--database-outline] size-5"></i>
                        <div>{t("data-manager")}</div>
                    </div>
                    <i className="icon-[mdi--chevron-right] size-5"></i>
                </div>
            </Button>
            <DataManagerProvider />
        </div>
    );
}
