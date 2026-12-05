import { z } from "zod";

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

const optionalExternalUrl = z
  .string()
  .trim()
  .max(2048, "链接地址过长")
  .refine((v) => {
    if (!v) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "链接地址必须为空或合法的 http:// / https:// 网址")
  .default("");

const optionalCoverUrl = z
  .string()
  .trim()
  .max(2048, "封面地址过长")
  .refine((v) => {
    if (!v) return true;
    if (v.startsWith("/")) return true;
    try {
      const parsed = new URL(v);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "封面地址必须以 / 或 http(s):// 开头")
  .default("");

const optionalSlug = z
  .string()
  .trim()
  .max(80, "标识过长")
  .refine(
    (v) => v === "" || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v),
    "项目标识仅支持小写字母、数字和连字符",
  )
  .default("");

export const createProjectInput = z.object({
  title: z.string().trim().min(1, "项目名称不能为空").max(80, "项目名称过长"),
  slug: optionalSlug,
  tagline: z.string().trim().max(120, "副标题过长").default(""),
  description: z.string().trim().max(1000, "项目介绍过长").default(""),
  cover: optionalCoverUrl,
  repoUrl: optionalExternalUrl,
  demoUrl: optionalExternalUrl,
  techStack: z.string().trim().max(240, "技术栈过长").default(""),
  status: z.enum(PROJECT_STATUSES).default("active"),
  period: z.string().trim().max(32, "时间段过长").default(""),
  isFeatured: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(-9999).max(9999).default(0),
  isVisible: z.boolean().default(true),
});

export const updateProjectInput = createProjectInput.partial();

export type CreateProjectInput = z.infer<typeof createProjectInput>;
export type UpdateProjectInput = z.infer<typeof updateProjectInput>;

export interface ProjectDto {
  id: number;
  title: string;
  slug: string;
  tagline: string;
  description: string;
  cover: string;
  repoUrl: string;
  demoUrl: string;
  techStack: string;
  techTags: string[];
  status: ProjectStatus;
  period: string;
  isFeatured: boolean;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string;
  updatedAt: string;
}

export function splitTechStack(raw: string): string[] {
  return raw
    .split(/[,，、/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 12);
}
