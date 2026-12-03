import frameBootstrap from "./frame.js?raw";
import workerBootstrap from "./worker.js?raw";

type Input = {
    code: string;
    args?: unknown[];
    files?: { index: number; file: File }[];
    libraries?: { source: string; global: string }[];
    timeout: number;
    signal?: AbortSignal;
    callHost?: (
        name: string,
        params: unknown,
        signal: AbortSignal,
    ) => Promise<unknown>;
};

const frameDocument =
    "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; base-uri 'none'; form-action 'none'\"><script>" +
    frameBootstrap +
    "</script>";

function createFrame() {
    const iframe = document.createElement("iframe");
    iframe.hidden = true;
    iframe.sandbox.add("allow-scripts");
    const ready = new Promise<void>((resolve) => {
        iframe.onload = () => resolve();
        iframe.srcdoc = frameDocument;
        document.body.append(iframe);
    });
    return { iframe, ready, dispose: () => iframe.remove() };
}

export function runSafe(input: Input) {
    input.signal?.throwIfAborted();
    const frame = createFrame();
    return run(input, frame).finally(frame.dispose);
}

/** Keep the trusted bootstrap warm while giving each execution a fresh Worker. */
export function createFastSandbox() {
    const frame = createFrame();
    const scope = new AbortController();
    return {
        run: (input: Input) =>
            run(
                {
                    ...input,
                    signal: input.signal
                        ? AbortSignal.any([input.signal, scope.signal])
                        : scope.signal,
                },
                frame,
            ),
        dispose() {
            scope.abort();
            frame.dispose();
        },
    };
}

function run(
    {
        code,
        args = [],
        files = [],
        libraries = [],
        timeout,
        signal,
        callHost,
    }: Input,
    { iframe, ready }: ReturnType<typeof createFrame>,
): Promise<unknown> {
    return new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        const channel = new MessageChannel();
        const execution = new AbortController();
        const calls = new Set<number>();
        let timer: ReturnType<typeof setTimeout>;
        let remaining = timeout;
        let armedAt: number;
        let done = false;
        const finish = (ok: boolean, value: unknown) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            execution.abort();
            signal?.removeEventListener("abort", abort);
            channel.port1.postMessage({ type: "stop" });
            channel.port1.close();
            channel.port2.close();
            if (ok) resolve(value);
            else
                reject(
                    value instanceof Error ? value : new Error(String(value)),
                );
        };
        const abort = () => finish(false, signal?.reason);
        const arm = () => {
            armedAt = performance.now();
            timer = setTimeout(
                () => finish(false, new Error("Sandbox execution timed out")),
                Math.max(0, remaining),
            );
        };
        channel.port1.onmessage = async ({ data }) => {
            if (done || !data) return;
            if (data.type === "result" && typeof data.ok === "boolean") {
                if (data.ok && calls.size)
                    finish(
                        false,
                        new Error(
                            "Sandbox returned with pending host calls; await every operation",
                        ),
                    );
                else finish(data.ok, data.value);
                return;
            }
            if (
                data.type !== "call" ||
                !Number.isSafeInteger(data.id) ||
                typeof data.name !== "string" ||
                calls.has(data.id)
            )
                return;
            if (calls.size >= 32) {
                channel.port1.postMessage({
                    id: data.id,
                    ok: false,
                    value: "Too many concurrent sandbox calls",
                });
                return;
            }
            if (!calls.size) {
                clearTimeout(timer);
                remaining -= performance.now() - armedAt;
            }
            calls.add(data.id);
            try {
                if (!callHost)
                    throw new Error("Host capabilities are unavailable");
                const value = await callHost(
                    data.name,
                    data.params,
                    execution.signal,
                );
                if (!done)
                    channel.port1.postMessage({ id: data.id, ok: true, value });
            } catch (error) {
                if (!done)
                    channel.port1.postMessage({
                        id: data.id,
                        ok: false,
                        value:
                            error instanceof Error
                                ? error.message
                                : String(error),
                    });
            } finally {
                calls.delete(data.id);
                if (!done && !calls.size) arm();
            }
        };
        void ready.then(() => {
            if (done) return;
            try {
                iframe.contentWindow?.postMessage(
                    {
                        type: "start",
                        bootstrap: workerBootstrap,
                        input: { code, args, files, libraries },
                    },
                    "*",
                    [channel.port2],
                );
            } catch (error) {
                finish(false, error);
            }
        });
        signal?.addEventListener("abort", abort, { once: true });
        arm();
    });
}
