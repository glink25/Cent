import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { z } from "zod";

declare const CENT_CLI_VERSION: string;

const packageName = "@glink25/cent-cli";
const latestUrl = "https://registry.npmjs.org/@glink25%2fcent-cli/latest";
const hour = 60 * 60 * 1000;
const version = z
    .string()
    .max(48)
    .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const releaseSchema = z.object({
    version,
    notes: z.array(z.string()).max(3),
});
const cacheSchema = z.object({
    checkedAt: z.number(),
    release: releaseSchema.optional(),
});
type CachedCheck = z.infer<typeof cacheSchema>;

function cacheDirectory() {
    const configured = process.env.XDG_CACHE_HOME;
    if (configured && isAbsolute(configured))
        return join(configured, "cent-cli");
    const directory =
        process.platform === "darwin"
            ? join(homedir(), "Library", "Caches")
            : process.platform === "win32"
              ? process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local")
              : join(homedir(), ".cache");
    return join(directory, "cent-cli");
}

async function readCache(path: string) {
    try {
        return cacheSchema.parse(JSON.parse(await readFile(path, "utf8")));
    } catch {
        return undefined;
    }
}

async function writeCache(directory: string, path: string, value: CachedCheck) {
    const temp = join(directory, `update-${randomUUID()}.tmp`);
    try {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(temp, JSON.stringify(value), {
            flag: "wx",
            mode: 0o600,
        });
        await rename(temp, path);
    } catch {
        await rm(temp, { force: true }).catch(() => {});
    }
}

async function fetchRelease() {
    try {
        const response = await fetch(latestUrl, {
            signal: AbortSignal.timeout(500),
            redirect: "error",
        });
        if (!response.ok) return undefined;
        const manifest = await response.json();
        if (manifest?.name !== packageName) return undefined;

        const latest = version.parse(manifest.version);
        const notes = z
            .array(z.unknown())
            .safeParse(manifest.centCliReleaseNotes);
        return {
            version: latest,
            notes: notes.success
                ? notes.data
                      .slice(0, 3)
                      .filter(
                          (note): note is string => typeof note === "string",
                      )
                      .map((note) =>
                          note
                              .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ")
                              .trim()
                              .slice(0, 200),
                      )
                      .filter(Boolean)
                : [],
        };
    } catch {
        return undefined;
    }
}

function isNewer(latest: string, current: string) {
    const latestParts = latest.split(".").map(BigInt);
    const currentParts = current.split(".").map(BigInt);
    for (const [index, part] of latestParts.entries()) {
        if (part !== currentParts[index]) return part > currentParts[index];
    }
    return false;
}

export async function notifyUpdate() {
    if (
        !process.stdout.isTTY ||
        !process.stderr.isTTY ||
        process.env.CI ||
        process.env.CENT_CLI_NO_UPDATE_CHECK === "1" ||
        !version.safeParse(CENT_CLI_VERSION).success
    )
        return;

    const directory = cacheDirectory();
    const path = join(directory, "update.json");
    const cached = await readCache(path);
    const now = Date.now();
    const fresh =
        cached &&
        cached.checkedAt <= now &&
        now - cached.checkedAt < (cached.release ? 24 * hour : hour);
    const release = fresh ? cached.release : await fetchRelease();
    if (!fresh) await writeCache(directory, path, { checkedAt: now, release });
    if (!release || !isNewer(release.version, CENT_CLI_VERSION)) return;

    const notes = release.notes.length
        ? release.notes.map((note) => `  - ${note}`)
        : [
              "  https://www.npmjs.com/package/" +
                  packageName +
                  "/v/" +
                  release.version,
          ];
    process.stderr.write(
        [
            "cent-cli update available: " +
                CENT_CLI_VERSION +
                " → " +
                release.version,
            ...notes,
            `  npm install -g ${packageName}@latest`,
            "",
        ].join("\n"),
    );
}
