import { z } from "zod";
import {
    assistantAuthorizationGeneration,
    hasAssistantGrant,
    rememberAssistantGrant,
} from "@/agent/assistant-grants";
import { createTool, finishToolAuthorization } from "@/assistant";
import { originalFetch } from "@/utils/fetch-proxy";
import { assistantScope, useAssistantLauncher } from "../launcher";

import { contentTypes, requestWebsite } from "./website-request";

const maxBytes = 256 * 1024;
export const browserFetchTool = createTool({
    name: "fetch",
    label: "Fetch",
    describe:
        "Request a public HTTPS resource without credentials. Use the user-provided HTTPS proxy URL if needed. The endpoint must allow CORS. Redirects are rejected. POST accepts plain text, form-encoded text, or JSON.",
    effect: "write",
    exposure: { native: true, code: true },
    codeWithoutBatch: true,
    codeApproval: "authorization",
    argSchema: z.strictObject({
        url: z.url().max(4096),
        method: z.enum(["GET", "HEAD", "POST"]).default("GET"),
        contentType: z.enum(contentTypes).optional(),
        body: z.string().optional(),
        mode: z.enum(["cors", "no-cors"]).default("cors"),
    }),
    returnSchema: z.object({
        type: z.literal("http"),
        status: z.number(),
        body: z.string(),
    }),
    handler: async ({ url, method, body, contentType, mode }, context) => {
        if (
            (context.surface === "code" && context.toolMode !== "code") ||
            context.source ||
            !context.authorizeTool ||
            !useAssistantLauncher.getState().open
        ) {
            throw new Error("Tool authorization is unavailable");
        }
        const target = new URL(url);
        if (
            target.protocol !== "https:" ||
            target.username ||
            target.password
        ) {
            throw new Error("Fetch requires an HTTPS URL without credentials.");
        }
        if (
            method !== "POST" &&
            (body !== undefined || contentType !== undefined)
        ) {
            throw new Error("Only POST accepts body and contentType.");
        }
        if (mode === "no-cors") {
            throw new Error(
                "This tool requires CORS because browsers only support cross-origin no-cors requests with redirect following.",
            );
        }
        if (new TextEncoder().encode(body ?? "").length > maxBytes) {
            throw new Error("Request body exceeds 256 KiB.");
        }
        target.hash = "";
        const scope = assistantScope();
        const [, book, account] = JSON.parse(scope) as [
            unknown,
            unknown,
            unknown,
        ];
        if (!book || account == null || account === "")
            throw new Error("No active ledger");
        const generation = assistantAuthorizationGeneration(scope);
        const key = JSON.stringify([scope, "chat", "website", target.origin]);
        const canRemember = method !== "POST";
        const closed = new AbortController();
        const unsubscribe = useAssistantLauncher.subscribe((state) => {
            if (!state.open) closed.abort();
        });
        const signal = AbortSignal.any(
            context.signal ? [context.signal, closed.signal] : [closed.signal],
        );
        const execute = () => {
            signal.throwIfAborted();
            if (
                assistantScope() !== scope ||
                assistantAuthorizationGeneration(scope) !== generation
            )
                throw new Error("Website authorization expired");
            return requestWebsite(
                originalFetch,
                target,
                method,
                body,
                contentType,
                signal,
            );
        };
        try {
            if (canRemember && hasAssistantGrant(scope, key))
                return await execute();
            return await finishToolAuthorization(
                {
                    id: crypto.randomUUID(),
                    scope: { type: "website", origin: target.origin },
                    details: {
                        url: target.href,
                        method,
                        ...(method === "POST"
                            ? {
                                  contentType: contentType ?? "text/plain",
                                  body: body ?? "",
                              }
                            : {}),
                    },
                    canRemember,
                },
                async (_id, approved, remember) => {
                    if (!approved)
                        throw new Error("Tool authorization was denied");
                    signal.throwIfAborted();
                    if (
                        assistantScope() !== scope ||
                        assistantAuthorizationGeneration(scope) !== generation
                    )
                        throw new Error("Website authorization expired");
                    if (canRemember && remember)
                        rememberAssistantGrant(scope, key, generation);
                    return execute();
                },
                context.authorizeTool,
                signal,
            );
        } finally {
            unsubscribe();
        }
    },
});
