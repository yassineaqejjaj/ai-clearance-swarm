import { readFile } from "node:fs/promises";
import path from "node:path";
import { AGENTS, type AgentId } from "./agents";

const cache = new Map<string, string>();

/** Reads skills/<skill>/SKILL.md (frontmatter stripped). Server-only. */
export async function loadSkill(agent: AgentId): Promise<string> {
  const skill = AGENTS[agent].skill;
  const hit = cache.get(skill);
  if (hit) return hit;
  const file = path.join(process.cwd(), "skills", skill, "SKILL.md");
  const raw = await readFile(file, "utf8");
  const body = raw.replace(/^---[\s\S]*?---\s*/, "").trim();
  cache.set(skill, body);
  return body;
}
