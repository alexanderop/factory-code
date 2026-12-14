import { scratchId } from "../../../shared/contracts.ts";
import { projectOf, type Model } from "../../app/model.ts";
import { matchingProjects } from "./state.ts";

export function projectChoices(m: Model) {
  const current = projectOf(m).id;
  const query = m.path.trim().toLowerCase();

  const projects = matchingProjects(
    m.data.projects,
    current,
    query,
    m.layout.pinnedProjects,
  ).map((p, index) => ({
    id: p.id,
    label: p.name,
    detail: p.path,
    current: p.id === current,
    shortcut: index < 9 ? "mod+" + (index + 1) : "",
  }));

  if (
    m.data.scratch &&
    ["no project", "without project", "none", "scratch"].some((term) =>
      term.includes(query),
    )
  ) {
    const index = query ? projects.length : projects[0]?.current ? 1 : 0;

    projects.splice(index, 0, {
      id: scratchId,
      label: "No project",
      detail: "",
      current: false,
      shortcut: m.keys.scratch,
    });
  }

  return projects;
}
