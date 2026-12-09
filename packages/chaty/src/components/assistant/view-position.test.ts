import { describe, expect, it } from "vitest";
import { chatIndicator } from "./state";
import { followReply, isAboveViewPosition } from "./view-position";

describe("reply following", () => {
    it("follows the bottom until the reply opening can reach the viewport top", () => {
        expect(followReply(160)).toEqual({ top: 160, reachedReply: false });
        expect(followReply(220, 330)).toEqual({
            top: 220,
            reachedReply: false,
        });
        expect(followReply(620, 330)).toEqual({ top: 330, reachedReply: true });
        expect(followReply(960, 330)).toEqual({ top: 330, reachedReply: true });
    });

    it("offers the downward return only above the reading anchor", () => {
        expect(isAboveViewPosition(240, 701)).toBe(true);
        expect(isAboveViewPosition(701, 240)).toBe(false);
        expect(isAboveViewPosition(699, 701)).toBe(false);
    });
});

describe("conversation indicators", () => {
    it("reports working and waiting states independently of selection", () => {
        expect(chatIndicator({ status: "running" })).toBe("running");
        expect(chatIndicator({ status: "attention" })).toBe("attention");
    });

    it("uses unread outcomes instead of treating old terminal states as new", () => {
        expect(chatIndicator({ status: "completed" })).toBe("idle");
        expect(chatIndicator({ status: "failed" })).toBe("idle");
        expect(
            chatIndicator({ status: "completed", unread: "completed" }),
        ).toBe("completed");
        expect(chatIndicator({ status: "failed", unread: "failed" })).toBe(
            "failed",
        );
    });
});
