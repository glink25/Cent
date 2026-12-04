import {
    createWorkerBootstrap,
    createWorkerSession,
} from "../playground/sandbox";

type Input = {
    code: string;
    args?: unknown[];
    timeout: number;
    signal?: AbortSignal;
    callHost?: (
        name: string,
        params: unknown,
        signal: AbortSignal,
    ) => Promise<unknown>;
};

/** Worker-only isolation for the same trust level as the existing widget runner. */
export function createFastSandbox() {
    const bootstrap = createWorkerBootstrap([]);
    const lifecycle = new AbortController();
    let spare: Worker | undefined;
    let prepare: ReturnType<typeof setTimeout> | undefined;
    const spawn = () => {
        const worker = spare ?? bootstrap.spawn();
        spare = undefined;
        prepare ??= setTimeout(() => {
            prepare = undefined;
            try {
                spare = bootstrap.spawn();
            } catch {
                // Surface startup errors from the requested execution.
            }
        }, 0);
        return worker;
    };
    const dispose = () => {
        if (lifecycle.signal.aborted) return;
        lifecycle.abort();
        clearTimeout(prepare);
        spare?.terminate();
        bootstrap.dispose();
        window.removeEventListener("pagehide", dispose);
    };
    window.addEventListener("pagehide", dispose, { once: true });

    return {
        async run({ code, args = [], timeout, signal, callHost }: Input) {
            const execution = new AbortController();
            const signals = [lifecycle.signal, execution.signal];
            if (signal) signals.push(signal);
            const executionSignal = AbortSignal.any(signals);
            const session = createWorkerSession(
                spawn,
                undefined,
                callHost &&
                    ((name, params) => callHost(name, params, executionSignal)),
            );
            try {
                return await session.runDefaultExport(
                    code,
                    args,
                    timeout,
                    executionSignal,
                );
            } finally {
                execution.abort();
                session.destroy();
            }
        },
        dispose,
    };
}
