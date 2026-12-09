let bootstrapUrl;
window.addEventListener("pagehide", () => {
    if (bootstrapUrl) URL.revokeObjectURL(bootstrapUrl);
});

window.addEventListener("message", (event) => {
    if (
        event.source !== window.parent ||
        event.data?.type !== "start" ||
        !event.ports[0]
    )
        return;
    const channel = event.ports[0];
    bootstrapUrl ??= URL.createObjectURL(
        new Blob([event.data.bootstrap], { type: "text/javascript" }),
    );
    try {
        const worker = new Worker(bootstrapUrl);
        const bridge = new MessageChannel();
        const stop = () => {
            window.removeEventListener("pagehide", stop);
            worker.terminate();
            bridge.port1.close();
            channel.close();
        };
        window.addEventListener("pagehide", stop, { once: true });
        channel.onmessage = ({ data }) => {
            if (data.type === "stop") stop();
            else bridge.port1.postMessage(data);
        };
        bridge.port1.onmessage = ({ data }) => {
            channel.postMessage(data);
            if (data.type === "result") stop();
        };
        worker.onerror = (error) => {
            channel.postMessage({
                type: "result",
                ok: false,
                value: error.message || "Unable to start isolated Worker",
            });
            stop();
        };
        worker.postMessage(event.data.input, [bridge.port2]);
    } catch (error) {
        channel.postMessage({
            type: "result",
            ok: false,
            value: String(error),
        });
        channel.close();
    }
});
