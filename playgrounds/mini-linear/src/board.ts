export const stages = ["Backlog", "Ready", "In progress", "Done"] as const;
export const priorities = ["Urgent", "High", "Medium", "Low"] as const;
export const labels = ["Design", "Feature", "Bug", "Research", "Docs"] as const;
export const members = ["Alex Chen", "Maya Diaz", "Leo Park", "Nina Shah"] as const;
export type Stage = (typeof stages)[number];
export interface Issue {
  id: number;
  title: string;
  description: string;
  stage: Stage;
  priority: (typeof priorities)[number];
  label: (typeof labels)[number];
  assignee: (typeof members)[number];
  points: number;
  comments: string[];
}
export function newIssue(stage: Stage): Issue {
  return {
    id: 0,
    title: "",
    description: "",
    stage,
    priority: "Medium",
    label: "Feature",
    assignee: members[0],
    points: 1,
    comments: [],
  };
}
export function matches(issue: Issue, query: string) {
  const fields = [issue.title, issue.description, "ORB-" + issue.id];
  return fields.some((field) => field.toLowerCase().includes(query.trim().toLowerCase()));
}
export function estimate(issues: readonly Issue[]) {
  return issues.reduce((sum, issue) => sum + issue.points, 0);
}
export function byPriority(a: Issue, b: Issue) {
  return priorities.indexOf(a.priority) - priorities.indexOf(b.priority) || b.id - a.id;
}
export function initials(member: string) {
  return member
    .split(" ")
    .map((word) => word[0])
    .join("");
}
