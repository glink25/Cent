self.addEventListener(
    "message",
    async (event) => {
        const port = event.ports[0];
        const { code, args, files, libraries } = event.data;
        const pending = new Map();
        const send = port.postMessage.bind(port);
        const removeUrl = URL.revokeObjectURL.bind(URL);
        const createUrl = URL.createObjectURL.bind(URL);
        let id = 0;
        port.onmessage = ({ data }) => pending.get(data.id)?.(data);
        Object.defineProperties(globalThis, {
            __FROM_TRANSFER__: { value: files },
            __CALL_HOST__: {
                value: (name, params) =>
                    new Promise((resolve, reject) => {
                        const callId = ++id;
                        pending.set(callId, ({ ok, value }) => {
                            pending.delete(callId);
                            if (ok) resolve(value);
                            else reject(new Error(String(value)));
                        });
                        try {
                            send({
                                type: "call",
                                id: callId,
                                name,
                                params,
                            });
                        } catch (error) {
                            pending.delete(callId);
                            reject(error);
                        }
                    }),
            },
        });
        try {
            // Opaque origin and CSP enforce storage and network isolation. Remove
            // worker factories as well, since the bootstrap needs worker-src blob:.
            for (
                let scope = self;
                scope;
                scope = Object.getPrototypeOf(scope)
            ) {
                for (const name of [
                    "Worker",
                    "SharedWorker",
                    "postMessage",
                    "importScripts",
                ]) {
                    if (scope === self || Object.hasOwn(scope, name)) {
                        Object.defineProperty(scope, name, {
                            value: undefined,
                            configurable: false,
                            writable: false,
                        });
                    }
                }
            }
            for (const library of libraries) {
                const url = createUrl(
                    new Blob([library.source], { type: "text/javascript" }),
                );
                try {
                    await import(url);
                    if (!Object.hasOwn(globalThis, library.global)) {
                        throw new Error(
                            "Unable to load sandbox library: " + library.global,
                        );
                    }
                } finally {
                    removeUrl(url);
                }
            }
            const url = createUrl(
                new Blob([code], { type: "text/javascript" }),
            );
            try {
                const entry = (await import(url)).default;
                if (typeof entry !== "function")
                    throw new Error("Expected a sandbox entry function");
                send({
                    type: "result",
                    ok: true,
                    value: await entry(...args),
                });
            } finally {
                removeUrl(url);
            }
        } catch (error) {
            send({
                type: "result",
                ok: false,
                value: error instanceof Error ? error.message : String(error),
            });
        }
    },
    { once: true },
);
