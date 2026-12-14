import { Schema as S } from "effect";

import { LocalProvider } from "./models.ts";

export const SkillProvider = LocalProvider;

export type SkillProvider = typeof SkillProvider.Type;

export const SkillTarget = S.Struct({
  provider: SkillProvider,
  environment: S.String,
});

export type SkillTarget = typeof SkillTarget.Type;

export const skillName = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/;

export const Skill = S.Struct({
  name: S.String.check(S.isPattern(skillName)),
  description: S.String.check(S.isMaxLength(240)),
  scope: S.Literals(["project", "personal", "plugin", "system"]),
  manual: S.Boolean,
});

export type Skill = typeof Skill.Type;

export const Skills = S.Array(Skill).check(S.isMaxLength(400));

export function describeSkill(text: string) {
  return text
    .replace(/[\s\p{C}]+/gu, " ")
    .trim()
    .slice(0, 240);
}
