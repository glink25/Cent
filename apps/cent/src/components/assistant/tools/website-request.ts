export const contentTypes = [
    "text/plain",
    "application/x-www-form-urlencoded",
    "application/json",
] as const;

export async function requestWebsite(
    fetchRequest: typeof fetch,
    target: URL,
    method: "GET" | "HEAD" | "POST",
    body: string | undefined,
    contentType: (typeof contentTypes)[number] | undefined,
    signal: AbortSignal,
) {
    const timeout = AbortSignal.timeout(15_000);
    const response = await fetchRequest(target, {
        method,
        body: method === "POST" ? (body ?? "") : undefined,
        headers:
            method === "POST"
                ? { "Content-Type": contentType ?? "text/plain" }
                : undefined,
        mode: "cors",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: AbortSignal.any([signal, timeout]),
    });
    return {
        type: "http",
        status: response.status,
        body: await response.text(),
    } as const;
}
