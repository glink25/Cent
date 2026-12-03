import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../../apps/cent/node_modules/vite/dist/node/index.js";
import { setTimeout } from "node:timers/promises";
const root = fileURLToPath(new URL("../../", import.meta.url));
const artifacts = await mkdtemp(join(tmpdir(), "cent-code-mode-"));
const output = join(artifacts, "dist");

await build({
    configFile: false,
    root,
    logLevel: "warn",
    build: {
        outDir: output,
        emptyOutDir: true,
        rollupOptions: { input: join(root, "scripts/qa/code-mode.html") },
    },
});

let redirects = 0;
function endpoint(req, res) {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (!pathname.startsWith("/qa/")) return false;
    // Local synthetic fixture. No requests are forwarded to other hosts.
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (pathname === "/qa/seed") {
        res.setHeader("Set-Cookie", "chaty_cookie_probe=present; Path=/");
        res.end("seeded");
    } else if (pathname === "/qa/large") {
        res.end("x".repeat(299997) + "END");
    } else if (pathname === "/qa/redirect") {
        res.writeHead(307, { Location: "/qa/redirect-target" }).end();
    } else if (pathname === "/qa/redirect-target") {
        redirects++;
        res.end();
    } else if (pathname === "/qa/redirect-count") {
        res.end(JSON.stringify({ count: redirects }));
    } else {
        let body = "";
        req.setEncoding("utf8");
        req.on("data", chunk => { body += chunk; });
        req.on("end", () => {
            res.setHeader("Set-Cookie", "chaty_cookie_leaked=yes; Path=/");
            res.end(JSON.stringify({ cookie: req.headers.cookie ?? "", method: req.method, body }));
        });
    }
    return true;
}

const origin = async server => {
    await new Promise((done, reject) => {
        server.once("error", reject).listen(0, "127.0.0.1", done);
    });
    return "http://127.0.0.1:" + server.address().port;
};
const primary = createServer(async (req, res) => {
    if (endpoint(req, res)) return;
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    const path = resolve(output, "." + pathname);
    if (!path.startsWith(output + sep)) {
        res.writeHead(404).end();
        return;
    }
    try {
        const mime = path.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8";
        const body = await readFile(path);
        res.writeHead(200, { "Content-Type": mime }).end(body);
    } catch {
        res.writeHead(404).end();
    }
});
const proxy = createServer((req, res) => {
    if (!endpoint(req, res)) res.writeHead(404).end();
});
const appOrigin = await origin(primary);
const proxyOrigin = await origin(proxy);
const profile = join(artifacts, "chrome-profile");
const chrome = process.env.CHROME_BIN
    ?? (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : "chromium");
const browser = spawn(chrome, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--remote-debugging-port=0", "--user-data-dir=" + profile, appOrigin + "/scripts/qa/code-mode.html",
], { stdio: "ignore" });
browser.on("error", error => console.error(error.message));
let socket;
try {
    let port;
    for (let n = 0; n < 100 && !port; n++) {
        try { port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; }
        catch { await setTimeout(75); }
    }
    if (!port) throw new Error("Chrome did not open");
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    socket = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    const call = (method, params) => new Promise((resolve, reject) => {
        const current = ++id;
        const listener = (e) => {
            const data = JSON.parse(e.data);
            if (data.method === "Runtime.exceptionThrown") console.error(data.params.exceptionDetails.exception?.description);
            if (data.method === "Log.entryAdded") console.error(data.params.entry.text);
            if (data.id !== current) return;
            socket.removeEventListener("message", listener);
            if (data.error) reject(new Error(JSON.stringify(data.error)));
            else resolve(data.result);
        };
        socket.addEventListener("message", listener);
        socket.send(JSON.stringify({ id: current, method, params }));
    });
    await call("Runtime.enable");
    await call("Log.enable");
    for (let n = 0; n < 80; n++) {
        const ready = await call("Runtime.evaluate", { expression: "typeof window.runQA", returnByValue: true });
        if (ready.result.value === "function") break;
        await setTimeout(100);
    }
    const output = await call("Runtime.evaluate", { expression: "window.runQA(" + JSON.stringify(proxyOrigin) + ")", awaitPromise: true, returnByValue: true });
    if (output.exceptionDetails) throw new Error(JSON.stringify(output.exceptionDetails));
    console.log(JSON.stringify(output.result.value, null, 2));
    if (Object.values(output.result.value).includes(false)) process.exitCode = 1;
} finally {
    socket?.close();
    browser.kill();
    await setTimeout(200);
    primary.close();
    proxy.close();
    await rm(artifacts, { recursive: true, force: true }).catch(() => undefined);
}
