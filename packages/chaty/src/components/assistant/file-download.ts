import { parsePlaygroundFileUrl } from "@glink25/agent-core/playground/files";
import { createContext } from "react";
import type { Chat } from "./state";

export const FileDownloadContext = createContext<
    ((messageId: string | undefined, path: string) => void) | undefined
>(undefined);

const fileTypes: Readonly<Record<string, string>> = {
    csv: "text/csv",
    gif: "image/gif",
    jpeg: "image/jpeg",
    jpg: "image/jpeg",
    json: "application/json",
    md: "text/markdown",
    pdf: "application/pdf",
    png: "image/png",
    svg: "image/svg+xml",
    txt: "text/plain",
    webp: "image/webp",
    zip: "application/zip",
};

export function fileFromReply(
    checkpoints: Chat["fileCheckpoints"],
    messageId: string | undefined,
    path: string,
): File | undefined {
    if (!messageId || !parsePlaygroundFileUrl(`chatyfile:///${path}`)) return;
    const files = checkpoints?.[messageId];
    if (!files || !Object.hasOwn(files, path)) return;
    const content = files[path];
    const name = path.split("/").at(-1) ?? path;
    const extension = name.includes(".")
        ? name.split(".").at(-1)?.toLowerCase()
        : undefined;
    const inferredType =
        extension && Object.hasOwn(fileTypes, extension)
            ? fileTypes[extension]
            : undefined;
    const type =
        inferredType ||
        (typeof content === "string" ? "" : content.type) ||
        "application/octet-stream";
    return new File([content], name, { type });
}

export function downloadFile(file: File) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.hidden = true;
    document.body.append(link);
    try {
        link.click();
    } finally {
        link.remove();
        // WebKit resolves the Blob asynchronously after deciding navigation policy.
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
}
