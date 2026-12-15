import { t } from "@/locale";
import { measure } from "@/measurement";
import createConfirmProvider from "../confirm";
import { isCancelError } from "../confirm/state";
import type { ImportData, ImportTarget } from "./import-data";
import { assertImportTarget } from "./import-store";
import { PreviewForm, type PreviewInput } from "./preview";

function PreviewTitle() {
    return t("import-preview");
}

const [ImportPreviewProvider, , openImportPreview] = createConfirmProvider<
    PreviewInput,
    number
>(PreviewForm, {
    dialogTitle: <PreviewTitle />,
    dialogModalClose: true,
    contentClassName:
        "h-full w-full max-h-full max-w-full rounded-none sm:rounded-md sm:max-h-[min(520px,calc(100vh-32px))] sm:w-[90vw] sm:max-w-[500px]",
});

export { ImportPreviewProvider };

export async function previewImport(
    data: ImportData,
    target: ImportTarget,
    options?: Pick<PreviewInput, "deduplicateBy" | "sourceCurrency">,
    signal?: AbortSignal,
) {
    signal?.throwIfAborted();
    assertImportTarget(target);
    const preview = openImportPreview({ data, target, ...options });
    const cancel = () => preview.cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    let count: number | undefined;
    try {
        count = await preview.promise.catch((error: unknown) => {
            if (!isCancelError(error)) throw error;
            return undefined;
        });
    } finally {
        signal?.removeEventListener("abort", cancel);
    }
    if (count && count > 0)
        measure("bill_created", { source: "import", item_count: count });
    return count !== undefined;
}
