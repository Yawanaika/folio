export const PROJECT_STATUSES = [
  "active",
  "building",
  "maintaining",
  "archived",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  active: "进行中",
  building: "构思打磨",
  maintaining: "长期维护",
  archived: "已归档",
};
