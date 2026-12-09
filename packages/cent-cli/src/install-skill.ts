import { randomUUID } from "node:crypto";
import {
    cp,
    lstat,
    mkdir,
    readFile,
    rename,
    unlink,
    writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { hasCode } from "./files";

const source = fileURLToPath(
    new URL("../skills/cent/SKILL.md", import.meta.url),
);

export async function installSkill(
    agent?: string,
    skillsDir?: string,
    force = false,
) {
    if (Boolean(agent) === Boolean(skillsDir))
        throw new Error("Specify exactly one of --agent or --skills-dir.");
    const home = homedir();
    if (agent === "codex") skillsDir = resolve(home, ".agents/skills");
    else if (agent === "claude-code")
        skillsDir = resolve(
            process.env.CLAUDE_CONFIG_DIR || resolve(home, ".claude"),
            "skills",
        );
    else if (agent)
        throw new Error("Expected --agent codex or --agent claude-code.");

    const dir = resolve(skillsDir!, "cent");
    await mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await lstat(dir)).isDirectory())
        throw new Error("Expected a skill directory");
    const dest = resolve(dir, "SKILL.md");
    const content = await readFile(source);
    try {
        await cp(source, dest, { force: false, errorOnExist: true });
        return { status: "installed", path: dest };
    } catch (error) {
        if (!hasCode(error, "ERR_FS_CP_EEXIST") && !hasCode(error, "EEXIST"))
            throw error;
    }
    if (!(await lstat(dest)).isFile())
        throw new Error("Expected a regular SKILL.md file");
    if (content.equals(await readFile(dest)))
        return { status: "unchanged", path: dest };
    if (!force)
        throw new Error(
            `A different skill exists at ${dest}. Use --force to replace it.`,
        );
    const temp = resolve(dir, `.cent-${randomUUID()}.tmp`);
    await writeFile(temp, content, { flag: "wx" });
    try {
        await rename(temp, dest);
    } catch (error) {
        await unlink(temp);
        throw error;
    }
    return { status: "updated", path: dest };
}
