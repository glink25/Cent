export type ViewPosition = {
    turn: string;
    part?: string;
    block?: { index: number; text: string };
    offset: number;
};

export const viewTolerance = 2;

export function followReply(bottom: number, replyStart?: number) {
    return {
        top: Math.min(bottom, Math.max(0, replyStart ?? bottom)),
        reachedReply:
            replyStart !== undefined && replyStart <= bottom + viewTolerance,
    };
}

export function isAtViewPosition(top: number, target: number) {
    return Math.abs(top - target) <= viewTolerance;
}

export function isAboveViewPosition(top: number, target: number) {
    return target - top > viewTolerance;
}

type Transcript = { container: HTMLElement; content: HTMLElement };

function topOf(container: HTMLElement, element: HTMLElement) {
    return (
        element.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        container.clientTop +
        container.scrollTop
    );
}

function turnAtTop(content: HTMLElement, top: number) {
    const elements = content.children;
    let low = 0;
    let high = elements.length;
    while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (elements[middle].getBoundingClientRect().bottom > top)
            high = middle;
        else low = middle + 1;
    }
    return elements.item(low) as HTMLElement | null;
}

function findTurn(content: HTMLElement, id: string) {
    return content.querySelector<HTMLElement>(
        `:scope > [data-view-turn="${CSS.escape(id)}"]`,
    );
}

function parts(turn: HTMLElement) {
    return Array.from(turn.querySelectorAll<HTMLElement>("[data-view-part]"));
}

function blocks(part: HTMLElement) {
    if (part.dataset.viewPart !== "reply") return [];
    return Array.from(
        part.querySelectorAll<HTMLElement>(".prose > :not(ul, ol), .prose li"),
    ).filter((block) => !block.closest("[inert]") && block.offsetHeight > 0);
}

function blockText(block: HTMLElement) {
    return (block.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
}

function atTop(elements: HTMLElement[], top: number) {
    return elements.find(
        (element) => element.getBoundingClientRect().bottom > top,
    );
}

export function readViewPosition({
    container,
    content,
}: Transcript): ViewPosition | undefined {
    const top = container.getBoundingClientRect().top + container.clientTop;
    const turn = turnAtTop(content, top);
    if (!turn?.dataset.viewTurn) return;
    const part = atTop(parts(turn), top);
    const blockList = part ? blocks(part) : [];
    const block = atTop(blockList, top);
    const anchor = block ?? part ?? turn;
    const rect = anchor.getBoundingClientRect();
    // Keep the gap when the viewport starts just above the next content block.
    const offset = (top - rect.top) / Math.max(1, rect.height);
    return {
        turn: turn.dataset.viewTurn,
        part: part?.dataset.viewPart,
        block: block && {
            index: blockList.indexOf(block),
            text: blockText(block),
        },
        offset: Math.round(Math.min(1, offset) * 1000) / 1000,
    };
}

export function locateViewPosition(
    { container, content }: Transcript,
    position: ViewPosition,
): number | undefined {
    const turn = findTurn(content, position.turn);
    if (!turn) return;
    const part = parts(turn).find(
        (item) => item.dataset.viewPart === position.part,
    );
    const blockList = part ? blocks(part) : [];
    const hint = position.block;
    let block = hint && blockList[hint.index];
    if (hint?.text && (!block || !blockText(block).startsWith(hint.text))) {
        block = blockList.find((item) => blockText(item).startsWith(hint.text));
    }
    const anchor = block ?? part ?? turn;
    const exact = hint ? Boolean(block) : !position.part || Boolean(part);
    return (
        topOf(container, anchor) +
        (exact ? anchor.getBoundingClientRect().height * position.offset : 0)
    );
}

export function replyStart({ container, content }: Transcript, turnId: string) {
    const turn = findTurn(content, turnId);
    const reply = turn?.querySelector<HTMLElement>('[data-view-part="reply"]');
    if (reply) return topOf(container, reply);
}
