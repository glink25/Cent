import { VisuallyHidden } from "radix-ui";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { useShallow } from "zustand/shallow";
import { useUserStore } from "@/store/user";
import { cn } from "@/utils";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogOverlay,
    DialogPortal,
    DialogTitle,
} from "../ui/dialog";
import { useGlobalConfirmStore } from "./state"; // 引入上面创建的全局 store

export default function createConfirmProvider<Value, Returned = Value>(
    Form: (props: {
        edit?: Value;
        onCancel?: () => void;
        onConfirm?: (v: Returned) => void;
    }) => ReactNode,
    {
        dialogTitle,
        dialogDescription = dialogTitle,
        dialogModalClose,
        contentClassName,
        fade,
        swipe,
        initialFocus,
        onExitComplete,
    }: {
        dialogTitle: string | ReactNode;
        dialogDescription?: string | ReactNode;
        dialogModalClose?: boolean;
        contentClassName?: string;
        fade?: boolean;
        swipe?: boolean;
        initialFocus?: string;
        onExitComplete?: () => void;
    },
) {
    // 1. 为每个 Provider 实例生成一个唯一的 ID (在闭包中唯一)
    const instanceId = `confirm_${Math.random().toString(36).slice(2, 9)}`;

    function Confirm() {
        const folderExpired =
            useUserStore((state) => state.expired) &&
            localStorage.getItem("SYNC_ENDPOINT") === "folder";
        const returnFocusRef = useRef<HTMLElement | null>(null);
        // 2. 仅监听属于自己 ID 的那部分状态
        const state = useGlobalConfirmStore(
            useShallow((s) => s.instances[instanceId]),
        );
        const layerStyle = useMemo(
            () =>
                state?.zIndex != null
                    ? { zIndex: `${state.zIndex}` }
                    : undefined,
            [state?.zIndex],
        );
        // 3. 组件卸载时清理全局 Store 中的数据，避免内存泄漏
        useEffect(() => {
            return () => useGlobalConfirmStore.getState().remove(instanceId);
        }, []);
        // 如果该实例还未初始化（从未调用过 open），则不渲染
        if (!state) return null;

        const { visible, edit, controller, openId } = state;

        const onCancel = () => {
            controller?.cancel();
        };

        const onConfirm = (v: Returned) => {
            controller?.resolve(v);
            useGlobalConfirmStore.getState().update(instanceId, {
                visible: false,
                controller: undefined,
            });
        };

        const retryInitialFocus = (content: HTMLDivElement) => {
            const active = document.activeElement;
            if (
                !initialFocus ||
                !content.isConnected ||
                (active !== document.body && active !== content)
            )
                return;

            const { instances } = useGlobalConfirmStore.getState();
            const current = instances[instanceId];
            if (!current?.visible || current.openId !== openId) return;
            const covered = Object.entries(instances).some(
                ([id, instance]) =>
                    id !== instanceId &&
                    instance.visible &&
                    (instance.zIndex ?? 0) >= (current.zIndex ?? 0),
            );
            if (covered) return;

            content.querySelector<HTMLElement>(initialFocus)?.focus({
                preventScroll: true,
            });
        };

        return (
            <Dialog
                key={openId}
                open={visible}
                modal={!folderExpired}
                onOpenChange={(v) => {
                    if (!v) onCancel();
                }}
            >
                <DialogPortal onExitComplete={onExitComplete}>
                    {folderExpired ? (
                        <div
                            aria-hidden="true"
                            className="fixed inset-0 bg-black/50"
                            style={layerStyle}
                        />
                    ) : (
                        <DialogOverlay
                            className="fixed inset-0 bg-black/50"
                            style={layerStyle}
                        />
                    )}
                    <div
                        className="fixed top-0 left-0 w-full h-full flex justify-center items-center pointer-events-none"
                        style={layerStyle}
                    >
                        <DialogContent
                            data-confirm-id={instanceId}
                            fade={fade}
                            swipe={swipe}
                            className={cn(
                                "pointer-events-auto bg-background max-h-[55vh] w-[90vw] max-w-[500px] rounded-md overflow-y-auto",
                                contentClassName,
                            )}
                            onOpenAutoFocus={(e) => {
                                returnFocusRef.current =
                                    document.activeElement instanceof
                                    HTMLElement
                                        ? document.activeElement
                                        : null;
                                e.preventDefault();
                                const content = e.target as HTMLElement;
                                const target = initialFocus
                                    ? content.querySelector<HTMLElement>(
                                          initialFocus,
                                      )
                                    : null;
                                target?.focus({ preventScroll: true });
                                if (
                                    !target ||
                                    document.activeElement !== target
                                ) {
                                    content.focus({ preventScroll: true });
                                }
                            }}
                            onEnterAnimationEnd={
                                initialFocus ? retryInitialFocus : undefined
                            }
                            onCloseAutoFocus={(e) => {
                                e.preventDefault();
                                const target = returnFocusRef.current;
                                if (
                                    !target?.isConnected ||
                                    target.closest(
                                        '[inert], [hidden], [aria-hidden="true"]',
                                    ) ||
                                    target.matches(":disabled")
                                )
                                    return;
                                const instances =
                                    useGlobalConfirmStore.getState().instances;
                                const ownerId = target
                                    .closest("[data-confirm-id]")
                                    ?.getAttribute("data-confirm-id");
                                const owner = ownerId
                                    ? instances[ownerId]
                                    : undefined;
                                if (ownerId && !owner?.visible) return;
                                const covered = Object.entries(instances).some(
                                    ([id, instance]) =>
                                        id !== ownerId &&
                                        instance.visible &&
                                        (!owner ||
                                            (instance.zIndex ?? 0) >=
                                                (owner.zIndex ?? 0)),
                                );
                                if (!covered)
                                    target.focus({ preventScroll: true });
                            }}
                            onInteractOutside={(e) => {
                                const target = e.target;
                                if (
                                    !dialogModalClose ||
                                    (target instanceof Element &&
                                        target.closest("[data-sonner-toaster]"))
                                ) {
                                    e.preventDefault();
                                }
                            }}
                        >
                            <VisuallyHidden.Root>
                                <DialogTitle>{dialogTitle}</DialogTitle>
                                <DialogDescription>
                                    {dialogDescription}
                                </DialogDescription>
                            </VisuallyHidden.Root>
                            <Form
                                edit={edit}
                                onCancel={onCancel}
                                onConfirm={onConfirm}
                            />
                        </DialogContent>
                    </div>
                </DialogPortal>
            </Dialog>
        );
    }

    // 4. 暴露的 open 方法封装了 instanceId
    const confirm = (value?: Value) => {
        const [promise, cancel] = useGlobalConfirmStore
            .getState()
            .open<Value, Returned>(instanceId, value);
        return promise;
    };

    const withController = (value?: Value) => {
        const [promise, cancel] = useGlobalConfirmStore
            .getState()
            .open<Value, Returned>(instanceId, value);
        return { promise, cancel };
    };

    return [Confirm, confirm, withController] as const;
}
