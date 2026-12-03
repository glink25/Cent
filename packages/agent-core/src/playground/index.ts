import type { Skill } from "../assistant";
import { parseSkillMetadata } from "../assistant/parser";
import playgroundSkill from "./skill.md?raw";

export type { PlaygroundFileStore, PlaygroundFiles } from "./files";
export { createPlaygroundTool, PlaygroundTool } from "./tool";
export const PlaygroundSkill: Skill = parseSkillMetadata(playgroundSkill);
