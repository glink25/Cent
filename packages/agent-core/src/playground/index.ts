import type { Skill } from "../assistant";
import { parseSkillMetadata } from "../assistant/parser";
import playgroundSkill from "./skill.md?raw";

export type { PlaygroundFileStore, PlaygroundFiles } from "./files";
export { CodeModeTool, createCodeModeTool } from "./tool";
export const CodeModeSkill: Skill = parseSkillMetadata(playgroundSkill);
