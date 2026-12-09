import { toast } from "sonner";
import { useWidget } from "@/hooks/use-widget";
import PopupLayout from "@/layouts/popup-layout";
import { useIntl } from "@/locale";
import { isCancelError } from "../confirm/state";
import modal from "../modal";
import { showSortableList } from "../sortable";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { showWidgetEdit } from "./edit-form";
import WidgetPreview from "./preview";

export default function WidgetList({ onCancel }: { onCancel?: () => void }) {
    const t = useIntl();
    const { widgets, remove, reorder, homeWidgets, toggleHomeWidget } =
        useWidget();

    return (
        <PopupLayout
            onBack={onCancel}
            title={t("widget-settings")}
            className="h-full overflow-hidden"
        >
            <div className="flex items-center justify-between px-2">
                <div className="px-2 text-xs text-foreground/80">
                    {t("widget-list-description")}
                </div>
                <Button
                    variant="ghost"
                    className="p-1 h-fit"
                    aria-label={t("sort")}
                    disabled={widgets.length < 2}
                    onClick={async () => {
                        try {
                            const ordered = await showSortableList(
                                widgets.map(({ id, name }) => ({ id, name })),
                            );
                            await reorder(ordered.map(({ id }) => id));
                        } catch (error) {
                            if (!isCancelError(error)) {
                                toast.error(t("widget-sort-save-failed"));
                            }
                        }
                    }}
                >
                    <i className="icon-[mdi--reorder-horizontal]" />
                </Button>
            </div>
            <div className="flex-1 flex flex-col overflow-hidden">
                <div className="w-full flex-1 overflow-y-auto flex flex-col gap-2 p-2">
                    <Button
                        variant="outline"
                        className="shrink-0"
                        onClick={async () => {
                            await showWidgetEdit();
                        }}
                    >
                        <i className="icon-[mdi--add]" />
                        {t("add-widget")}
                    </Button>
                    {widgets.map((widget) => (
                        <div
                            key={widget.id}
                            className="border rounded-md shadow-md py-4 px-4 bg-card flex flex-col gap-2"
                        >
                            <div className="flex items-center justify-between">
                                <div className="font-medium">{widget.name}</div>
                                <div className="flex items-center gap-4">
                                    <div className="text-xs opacity-60 max-w-20 truncate">
                                        {widget.permissions.join(", ")}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        className="w-[24px] h-[24px] text-xs p-0"
                                        onClick={async () => {
                                            await showWidgetEdit(widget);
                                        }}
                                    >
                                        <i className="icon-[mdi--edit-outline]" />
                                    </Button>
                                    <Button
                                        variant="destructive"
                                        className="w-[24px] h-[24px] p-0"
                                        onClick={async () => {
                                            await modal.prompt({
                                                title: t(
                                                    "are-you-sure-to-delete-this-widget",
                                                ),
                                            });
                                            await remove(widget.id);
                                        }}
                                    >
                                        <i className="icon-[mdi--delete]" />
                                    </Button>
                                </div>
                            </div>
                            <div className="h-[120px] w-full bg-card rounded-lg shadow overflow-hidden border">
                                <WidgetPreview widget={widget} />
                            </div>
                            <div className="flex items-center justify-end gap-2">
                                <span className="text-xs opacity-60">
                                    {t("show-in-home")}
                                </span>
                                <Switch
                                    checked={homeWidgets.some(
                                        (w) => w.id === widget.id,
                                    )}
                                    onCheckedChange={async () => {
                                        await toggleHomeWidget(widget.id);
                                    }}
                                />
                            </div>
                        </div>
                    ))}
                    <Button
                        asChild
                        variant="link"
                        className="self-center shrink-0"
                    >
                        <a
                            href="https://github.com/glink25/Cent/discussions/categories/widget-showcase?discussions_q=is%3Aopen+category%3A%22Widget+Showcase%22"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {t("widget-showcase")}
                        </a>
                    </Button>
                </div>
            </div>
        </PopupLayout>
    );
}
