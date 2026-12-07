import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const [platform = "all", mode = "full"] = process.argv.slice(2);
const platforms = ["web", "ios", "android"];
if (![...platforms, "all"].includes(platform) || !["full", "runtime"].includes(mode)) {
    throw new Error("Usage: node run.mjs [all|web|ios|android] [full|runtime]");
}

const web = resolve(import.meta.dirname, "../../../..");
const ios = resolve(process.env.CENT_WIDGET_IOS_REPO ?? resolve(web, "../cent-x"), "CentX");
const android = resolve(process.env.CENT_WIDGET_ANDROID_REPO ?? resolve(web, "../centx"));
const uiCase = process.env.CENT_WIDGET_UI_CASE;
const runtimeCase = process.env.CENT_WIDGET_CASE;
const includeUI = mode === "full" && !runtimeCase;

function run(cwd, command, args, extra = {}, capture = false) {
    const result = spawnSync(command, args, {
        cwd, env: { ...process.env, ...extra }, encoding: "utf8",
        stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    });
    if (capture && result.stdout) process.stdout.write(result.stdout);
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(`${command} exited with ${result.status ?? result.signal}`);
    return result.stdout ?? "";
}

if (platform === "all") {
    run(web, "node", ["apps/cent/scripts/widget-parity/sync.mjs", resolve(ios, ".."), android]);
}

const checks = {
    web() {
        run(web, "node", ["--test", "apps/cent/scripts/widget-runtime.test.mjs"]);
        if (!includeUI) return;
        for (const name of uiCase ? [uiCase] : ["372", "379", "378"]) {
            run(web, "node", ["apps/cent/scripts/widget-parity/browser.mjs"], { CENT_WIDGET_UI_CASE: name });
        }
    },
    ios() {
        const device = process.env.CENT_WIDGET_IOS_DEVICE;
        if (!device) throw Error("Set CENT_WIDGET_IOS_DEVICE to an iOS Simulator UDID");
        run(ios, "xcodegen", ["generate"]);
        const options = ["-project", "CentX.xcodeproj", "-destination", `platform=iOS Simulator,id=${device}`,
            "-parallel-testing-enabled", "NO", "CODE_SIGNING_ALLOWED=NO"];
        const tests = ["-only-testing:CentXTests/WidgetParityTests"];
        if (!runtimeCase) tests.push("-only-testing:CentXTests/WidgetV2Tests");
        run(ios, "xcodebuild", [...options, "-scheme", "CentX", ...tests, "test"],
            runtimeCase ? { TEST_RUNNER_CENT_WIDGET_CASE: runtimeCase } : {});
        if (!includeUI || uiCase === "379") return;
        const selector = {
            372: "testOriginalAccountWidgetOpensAndSavesFromHome",
            378: "testAnimatedWebPPlaysBothFramesFromHome",
        }[uiCase];
        run(ios, "xcodebuild", [...options, "-scheme", "WidgetParityUI",
            ...(selector ? [`-only-testing:WidgetParityUITests/WidgetParityUITests/${selector}`] : []), "test"]);
    },
    android() {
        const device = process.env.CENT_WIDGET_ANDROID_DEVICE;
        if (!device) throw Error("Set CENT_WIDGET_ANDROID_DEVICE to an Android emulator serial");
        const adb = (args, capture = false) => run(android, "adb", ["-s", device, ...args], {}, capture);
        if (adb(["shell", "getprop", "ro.kernel.qemu"], true).trim() !== "1") {
            throw Error("Choose an Android emulator for the isolated Widget QA package");
        }
        const app = "com.glink25.dailycent.widgetqa";
        run(android, "./gradlew", [":androidApp:assembleDebug", ":androidApp:assembleDebugAndroidTest"], { APP_APPLICATION_ID: app });
        adb(["install", "-r", "androidApp/build/outputs/apk/debug/androidApp-debug.apk"]);
        adb(["install", "-r", "androidApp/build/outputs/apk/androidTest/debug/androidApp-debug-androidTest.apk"]);
        const tests = ["WidgetParityTest"];
        if (!runtimeCase) tests.push("WidgetV2RuntimeTest");
        if (includeUI && (!uiCase || uiCase === "372")) tests.push("WidgetParityHomeTest");
        if (includeUI && !uiCase) tests.push("WidgetV2VisualTest");
        if (includeUI && uiCase === "378") tests.push("WidgetV2VisualTest#webpRendersBothFrames");
        const output = adb(["shell", "am", "instrument", "-w", "-e", "class",
            tests.map(name => "com.glink25.dailycent.widget." + name).join(","),
            ...(runtimeCase ? ["-e", "widgetCase", runtimeCase] : []),
            app + ".test/androidx.test.runner.AndroidJUnitRunner"], true);
        if (!/^OK \(\d+ tests?\)/m.test(output)) throw Error("Android instrumentation did not pass");
    },
};

for (const name of platform === "all" ? platforms : [platform]) {
    console.log("\n## " + name);
    try { checks[name](); }
    catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
