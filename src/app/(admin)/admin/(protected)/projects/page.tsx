import { getProjectsService } from "@/server/modules/projects";
import { ProjectsAdminClient } from "./ProjectsAdminClient";

export const dynamic = "force-dynamic";

export default function AdminProjectsPage() {
  const initialItems = getProjectsService().listAdmin();
  return <ProjectsAdminClient initialItems={initialItems} />;
}
