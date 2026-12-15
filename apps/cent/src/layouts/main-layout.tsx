import { Toaster } from "@glink25/toast";
import { useEffect, useRef } from "react";
import { Outlet } from "react-router";
import { showFolderReLoginToast } from "@/api/endpoints/folder";
import Assistant from "@/components/assistant";
import { usePageEnv } from "@/components/assistant/tools/env";
import { AttachmentViewerProvider } from "@/components/attachment-viewer";
import { BillEditorProvider } from "@/components/bill-editor";
import { BillInfoProvider } from "@/components/bill-info";
import { TagListProvider } from "@/components/bill-tag";
import BookGuide from "@/components/book";
import { BookConfirmProvider } from "@/components/book/util";
import { BudgetEditProvider, BudgetProvider } from "@/components/budget";
import { BudgetDetailProvider } from "@/components/budget/detail";
import { CategoryListProvider } from "@/components/category";
import { CurrencyListProvider } from "@/components/currency";
import { ImportPreviewProvider } from "@/components/data-manager/preview-form";
import modal, { ModalProvider } from "@/components/modal";
import Navigation from "@/components/navigation";
import {
    ScheduledEditProvider,
    ScheduledProvider,
} from "@/components/scheduled";
import { Settings } from "@/components/settings";
import { SortableListProvider } from "@/components/sortable";
import { SortableListWithEnableProvider } from "@/components/sortable/enable";
import { SortableGroupProvider } from "@/components/sortable/group";
import { TooltipProvider } from "@/components/ui/tooltip";
import WebMcpApproval from "@/components/webmcp-approval";
import { WidgetEditProvider } from "@/components/widget/edit-form";
import { useApplyIncomeExpenseColors } from "@/hooks/use-income-expense-colors";
import {
    useQuickEntryByClipboard,
    useQuickEntryByRelayr,
    useQuickGoAdd,
} from "@/hooks/use-quick-entry";
import { useScheduled } from "@/hooks/use-scheduled";
import { ThemeProvider } from "@/hooks/use-theme";
import { useUrlHandler } from "@/hooks/use-url-handler";
import { measure } from "@/measurement";
import { useMeasurementUsageSnapshot } from "@/measurement/usage-snapshot";
import { useLedgerStore } from "@/store/ledger";
import { usePreferenceStore } from "@/store/preference";
import { useUserStore } from "@/store/user";
import { startBackgroundPredict } from "@/utils/predict";
import { ZenDialogProvider } from "@/zen";

let zenStatusMeasured = false;

export default function MainLayout() {
    const folderExpired =
        useUserStore((state) => state.expired) &&
        localStorage.getItem("SYNC_ENDPOINT") === "folder";
    useEffect(() => {
        if (folderExpired) showFolderReLoginToast(modal);
    }, [folderExpired]);
    usePageEnv();
    useMeasurementUsageSnapshot();
    useQuickGoAdd();
    useQuickEntryByClipboard();
    useQuickEntryByRelayr();
    useUrlHandler(); // 处理标准 URL 链接唤起

    const zenEnabled = useLedgerStore((state) => {
        if (!state.infos) return undefined;
        const userId = useUserStore.getState().id;
        return Boolean(state.infos.meta.personal?.[userId]?.zen?.enabled);
    });
    useEffect(() => {
        if (zenEnabled === undefined || zenStatusMeasured) return;
        zenStatusMeasured = true;
        measure("zen_status", { enabled: zenEnabled });
    }, [zenEnabled]);

    useEffect(() => {
        // predict
        if (usePreferenceStore.getState().smartPredict) {
            startBackgroundPredict();
        }
    }, []);

    // 自动周期记账
    const { applyScheduled } = useScheduled();
    const applyScheduledRef = useRef(applyScheduled);
    applyScheduledRef.current = applyScheduled;
    useEffect(() => {
        applyScheduledRef.current();
    }, []);

    useApplyIncomeExpenseColors();

    return (
        <ThemeProvider>
            <TooltipProvider>
                <Navigation />
                <div className="flex w-full h-full sm:pl-18">
                    <div className="min-w-0 flex-1 h-full">
                        <Outlet />
                    </div>
                    <Assistant />
                </div>
                <BillEditorProvider />
                <BillInfoProvider />
                <AttachmentViewerProvider />
                <SortableListProvider />
                <SortableListWithEnableProvider />
                <SortableGroupProvider />
                <Settings />
                <ImportPreviewProvider />
                <WidgetEditProvider />
                <CurrencyListProvider />
                <BookGuide />
                <BookConfirmProvider />
                <BudgetProvider />
                <BudgetEditProvider />
                <BudgetDetailProvider />
                <ScheduledProvider />
                <ScheduledEditProvider />
                <TagListProvider />
                <CategoryListProvider />
                <ZenDialogProvider />
                <ModalProvider />
                <WebMcpApproval />
                <Toaster duration={Infinity} />
            </TooltipProvider>
        </ThemeProvider>
    );
}
