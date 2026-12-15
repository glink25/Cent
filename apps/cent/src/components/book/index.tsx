import { Dialog, VisuallyHidden } from "radix-ui";
import { useIntl } from "@/locale";
import { useBookStore } from "@/store/book";
import { useIsLogin, useUserStore } from "@/store/user";
import { cn } from "@/utils";
import { Button } from "../ui/button";
import { BookForm } from "./form";
import { showBookGuide } from "./util";

export default function BookGuide() {
    const t = useIntl();
    const isLogin = useIsLogin();
    const folderExpired =
        useUserStore((s) => s.expired) &&
        localStorage.getItem("SYNC_ENDPOINT") === "folder";
    const { currentBookId } = useBookStore();
    if (!isLogin) {
        return null;
    }
    if (currentBookId !== undefined) {
        return null;
    }

    return (
        <Dialog.Root open={currentBookId === undefined} modal={!folderExpired}>
            <Dialog.Portal>
                {folderExpired ? (
                    <div className="fixed z-[2] inset-0 bg-black/50" />
                ) : (
                    <Dialog.Overlay className="fixed z-[2] inset-0 bg-black/50 data-[state=open]:animate-overlay-show" />
                )}
                <Dialog.Content
                    className={cn(
                        "fixed z-[3] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-background max-h-[55vh] w-fit max-w-[500px] rounded-md data-[state=open]:animate-content-show",
                    )}
                >
                    <VisuallyHidden.Root>
                        <Dialog.Title>{t("select-a-book")}</Dialog.Title>
                        <Dialog.Description>
                            {t("select-a-book")}
                        </Dialog.Description>
                    </VisuallyHidden.Root>
                    <BookForm />
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

export function BookSettings() {
    const t = useIntl();
    return (
        <div className="backup">
            <Button
                onClick={() => {
                    showBookGuide();
                }}
                variant="ghost"
                className="w-full py-4 rounded-none h-auto"
            >
                <div className="w-full px-4 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                        <i className="icon-[mdi--book-cog-outline] size-5"></i>
                        {t("ledger-books")}
                    </div>
                    <i className="icon-[mdi--chevron-right] size-5"></i>
                </div>
            </Button>
        </div>
    );
}
