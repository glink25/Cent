import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Conversation, createConversations } from "./state";
import {
    followReply,
    isAboveViewPosition,
    isAtViewPosition,
    locateViewPosition,
    readViewPosition,
    replyStart,
    type ViewPosition,
} from "./view-position";

export function useTranscriptPosition(
    conversations: ReturnType<typeof createConversations>,
    chat: Conversation | undefined,
    visible: boolean,
) {
    const containerRef = useRef<HTMLDivElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const sync = useRef<((chat?: Conversation) => void) | undefined>(undefined);
    const controls = useRef<{
        onScroll(): void;
        scrollToTop(): void;
        scrollToBottom(): void;
        returnToReading(): void;
    } | null>(null);
    const [showReturn, setShowReturn] = useState(false);

    const chatId = chat?.id;
    const latestChat = useRef(chat);
    useLayoutEffect(() => {
        latestChat.current = chat;
        sync.current?.(chat);
    }, [chat]);

    useLayoutEffect(() => {
        setShowReturn(false);
        const container = containerRef.current;
        const content = contentRef.current;
        const record = chatId && conversations.get(chatId);
        if (!visible || !chatId || !record || !container || !content) return;

        const transcript = { container, content };
        let target = record.getViewPosition();
        let position: ViewPosition | undefined;
        let initialized = false;
        let following = false;
        let pinned = true;
        let turn = latestChat.current?.latestTurnId;
        let top = 0;
        let bottom = 0;
        let width = 0;
        let height = 0;
        let jumpFrame: number | undefined;

        const limit = (value: number) => Math.min(bottom, Math.max(0, value));
        const targetTop = () => {
            const value = target && locateViewPosition(transcript, target);
            return value === undefined ? undefined : limit(value);
        };
        const move = (value: number) => {
            container.scrollTop = limit(value);
            top = container.scrollTop;
        };
        const remember = () => {
            const destination = targetTop();
            position =
                pinned && destination !== undefined
                    ? target
                    : readViewPosition(transcript);
            if (position) record.saveViewPosition(position);
            setShowReturn(
                !pinned &&
                    destination !== undefined &&
                    isAboveViewPosition(top, destination),
            );
        };
        const cancelJump = () => {
            if (jumpFrame !== undefined) cancelAnimationFrame(jumpFrame);
            jumpFrame = undefined;
        };
        const interruptJump = () => {
            if (jumpFrame === undefined) return;
            cancelJump();
            top = container.scrollTop;
            const readingTop = targetTop();
            pinned =
                readingTop !== undefined && isAtViewPosition(top, readingTop);
            remember();
        };
        const interruptWithKey = (event: KeyboardEvent) => {
            if (
                [
                    "ArrowUp",
                    "ArrowDown",
                    "PageUp",
                    "PageDown",
                    "Home",
                    "End",
                    " ",
                ].includes(event.key)
            )
                interruptJump();
        };
        const jump = (
            destination: () => number | undefined,
            saveDestination = false,
        ) => {
            if (!initialized) return;
            cancelJump();
            const end = destination();
            if (end === undefined) return;
            following = false;
            const start = container.scrollTop;
            const finish = (value: number) => {
                jumpFrame = undefined;
                move(value);
                if (saveDestination) target = readViewPosition(transcript);
                const readingTop = targetTop();
                pinned =
                    readingTop !== undefined &&
                    isAtViewPosition(top, readingTop);
                remember();
            };
            if (
                isAtViewPosition(start, end) ||
                window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ) {
                finish(end);
                return;
            }
            const startedAt = performance.now();
            top = start;
            const animate = (now: number) => {
                const value = destination();
                if (value === undefined) {
                    finish(top);
                    return;
                }
                const progress = Math.max(
                    0,
                    Math.min(1, (now - startedAt) / 320),
                );
                const eased = 1 - (1 - progress) ** 3;
                const next = start + (value - start) * eased;
                if (isAtViewPosition(next, value)) {
                    finish(value);
                    return;
                }
                move(next);
                jumpFrame = requestAnimationFrame(animate);
            };
            jumpFrame = requestAnimationFrame(animate);
        };

        const update = (current?: Conversation) => {
            if (!container.clientWidth || !container.clientHeight) return;
            const resized =
                width !== container.clientWidth ||
                height !== container.clientHeight;
            width = container.clientWidth;
            height = container.clientHeight;
            bottom = Math.max(0, container.scrollHeight - height);

            if (!initialized) {
                const savedTop = targetTop();
                move(savedTop ?? bottom);
                if (savedTop === undefined)
                    target = readViewPosition(transcript);
                initialized = true;
                remember();
                conversations.view(chatId);
                return;
            }
            const turnId = current?.latestTurnId;
            if (turnId && turnId !== turn) {
                cancelJump();
                turn = turnId;
                following = true;
                pinned = true;
            } else if (jumpFrame !== undefined) {
                return;
            } else if (
                !resized &&
                !isAtViewPosition(container.scrollTop, limit(top))
            ) {
                // A manual scroll can happen before its scroll event is delivered.
                controls.current?.onScroll();
                return;
            }
            if (following && turn) {
                const result = followReply(
                    bottom,
                    replyStart(transcript, turn),
                );
                move(result.top);
                following = !result.reachedReply && Boolean(current?.pending);
                target = result.reachedReply
                    ? { turn, part: "reply", offset: 0 }
                    : (readViewPosition(transcript) ?? target);
            } else if (pinned) {
                const destination = targetTop();
                if (destination !== undefined) move(destination);
            } else if (resized && position) {
                const destination = locateViewPosition(transcript, position);
                if (destination !== undefined) move(destination);
            }
            top = container.scrollTop;
            remember();
        };

        controls.current = {
            onScroll() {
                if (
                    !initialized ||
                    jumpFrame !== undefined ||
                    !container.clientWidth ||
                    !container.clientHeight
                )
                    return;
                const next = limit(container.scrollTop);
                if (isAtViewPosition(next, limit(top))) return;
                following = false;
                const scrollingDown = next > top;
                top = next;
                if (scrollingDown)
                    target = readViewPosition(transcript) ?? target;
                const destination = targetTop();
                pinned =
                    scrollingDown ||
                    (destination !== undefined &&
                        isAtViewPosition(top, destination));
                remember();
            },
            scrollToTop: () => jump(() => 0),
            scrollToBottom: () => jump(() => bottom, true),
            returnToReading: () => jump(targetTop),
        };
        sync.current = update;
        update(latestChat.current);
        const observer = new ResizeObserver(() => update(latestChat.current));
        observer.observe(container);
        observer.observe(content);
        container.addEventListener("wheel", interruptJump, { passive: true });
        container.addEventListener("pointerdown", interruptJump);
        container.addEventListener("keydown", interruptWithKey);

        return () => {
            observer.disconnect();
            container.removeEventListener("wheel", interruptJump);
            container.removeEventListener("pointerdown", interruptJump);
            container.removeEventListener("keydown", interruptWithKey);
            cancelJump();
            sync.current = undefined;
            controls.current = null;
            if (position) record.saveViewPosition(position);
            void record.flush().catch((error) => {
                console.warn("[Chaty] Could not save reading position", error);
            });
            conversations.leaveView(chatId);
        };
    }, [chatId, conversations, visible]);

    return {
        containerRef,
        contentRef,
        onScroll: useCallback(() => controls.current?.onScroll(), []),
        scrollToTop: useCallback(() => controls.current?.scrollToTop(), []),
        scrollToBottom: useCallback(
            () => controls.current?.scrollToBottom(),
            [],
        ),
        returnToReading: useCallback(
            () => controls.current?.returnToReading(),
            [],
        ),
        showReturn,
    };
}
