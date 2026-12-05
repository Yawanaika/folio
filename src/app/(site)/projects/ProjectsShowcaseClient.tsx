"use client";

import { useMemo, useState } from "react";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_LABELS,
  type ProjectDto,
  type ProjectStatus,
} from "@/server/modules/projects/contracts";

function statusClassName(status: ProjectStatus): string {
  switch (status) {
    case "active":
      return "project-status is-active";
    case "building":
      return "project-status is-building";
    case "maintaining":
      return "project-status is-maintaining";
    case "archived":
      return "project-status is-archived";
  }
}

function ProjectActions({ item }: { item: ProjectDto }) {
  if (!item.demoUrl && !item.repoUrl) return null;
  return (
    <div className="project-actions">
      {item.demoUrl ? (
        <a
          href={item.demoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="project-action-link primary"
        >
          <span>在线访问</span>
          <span aria-hidden="true">↗</span>
        </a>
      ) : null}
      {item.repoUrl ? (
        <a
          href={item.repoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="project-action-link"
        >
          <span>源代码</span>
          <span aria-hidden="true">↗</span>
        </a>
      ) : null}
    </div>
  );
}

export function ProjectsShowcaseClient({ items }: { items: ProjectDto[] }) {
  const [activeStatus, setActiveStatus] = useState<ProjectStatus | "all">("all");

  const statusCounts = useMemo(() => {
    const counts = new Map<ProjectStatus, number>();
    for (const item of items) {
      counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const availableStatuses = PROJECT_STATUSES.filter(
    (s) => (statusCounts.get(s) ?? 0) > 0,
  );

  const filtered =
    activeStatus === "all"
      ? items
      : items.filter((item) => item.status === activeStatus);

  const featured = filtered.filter((item) => item.isFeatured);
  const regular = filtered.filter((item) => !item.isFeatured);

  if (items.length === 0) {
    return (
      <div className="empty-sheet">
        项目目录尚在整理中，可在管理后台「项目展示」页面添加你的个人作品与开源仓库。
      </div>
    );
  }

  return (
    <div className="projects-wrap">
      {availableStatuses.length > 1 ? (
        <nav className="filter-tabs" aria-label="项目阶段筛选">
          <button
            type="button"
            className={`filter-tab filter-tab-btn${activeStatus === "all" ? " active" : ""}`}
            onClick={() => setActiveStatus("all")}
          >
            全部 ({items.length})
          </button>
          {availableStatuses.map((statusKey) => (
            <button
              key={statusKey}
              type="button"
              className={`filter-tab filter-tab-btn${activeStatus === statusKey ? " active" : ""}`}
              onClick={() => setActiveStatus(statusKey)}
            >
              {PROJECT_STATUS_LABELS[statusKey]} ({statusCounts.get(statusKey) ?? 0})
            </button>
          ))}
        </nav>
      ) : null}

      {featured.length > 0 ? (
        <section className="projects-section" aria-label="精选项目">
          <h2 className="section-heading">
            <span>精选代表作</span>
            <span className="section-more">{featured.length}</span>
          </h2>

          <div className="projects-featured-list">
            {featured.map((item, idx) => (
              <article key={item.id} className="project-featured-card">
                <div className="project-featured-media">
                  {item.cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.cover}
                      alt={item.title}
                      className="project-cover-img"
                      loading="lazy"
                    />
                  ) : (
                    <div className="project-plate" aria-hidden="true">
                      <span className="project-plate-index">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="project-plate-slug">{item.slug}</span>
                      {item.period ? (
                        <span className="project-plate-period">{item.period}</span>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className="project-featured-body">
                  <div className="project-meta-row">
                    <span className="project-featured-kicker">精选</span>
                    <span className={statusClassName(item.status)}>
                      {PROJECT_STATUS_LABELS[item.status]}
                    </span>
                    {item.period ? (
                      <span className="project-period">{item.period}</span>
                    ) : null}
                  </div>

                  <h3 className="project-featured-title">{item.title}</h3>

                  {item.tagline ? (
                    <p className="project-tagline">{item.tagline}</p>
                  ) : null}

                  {item.description ? (
                    <p className="project-desc">{item.description}</p>
                  ) : null}

                  <div className="project-footer-row">
                    {item.techTags.length > 0 ? (
                      <div className="project-tech-list">
                        {item.techTags.map((tag) => (
                          <span key={tag} className="project-tech-item">
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span />
                    )}
                    <ProjectActions item={item} />
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {regular.length > 0 ? (
        <section className="projects-section" aria-label="项目目录">
          {featured.length > 0 ? (
            <h2 className="section-heading">
              <span>更多作品</span>
              <span className="section-more">{regular.length}</span>
            </h2>
          ) : null}

          <div className="projects-grid">
            {regular.map((item) => (
              <article key={item.id} className="project-card">
                {item.cover ? (
                  <div className="project-card-cover">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.cover}
                      alt={item.title}
                      className="project-cover-img"
                      loading="lazy"
                    />
                  </div>
                ) : null}

                <div className="project-card-body">
                  <div className="project-meta-row">
                    <span className={statusClassName(item.status)}>
                      {PROJECT_STATUS_LABELS[item.status]}
                    </span>
                    {item.period ? (
                      <span className="project-period">{item.period}</span>
                    ) : null}
                  </div>

                  <h3 className="project-card-title">{item.title}</h3>

                  {item.tagline ? (
                    <p className="project-tagline">{item.tagline}</p>
                  ) : null}

                  {item.description ? (
                    <p className="project-desc">{item.description}</p>
                  ) : null}

                  <div className="project-card-foot">
                    {item.techTags.length > 0 ? (
                      <div className="project-tech-list">
                        {item.techTags.map((tag) => (
                          <span key={tag} className="project-tech-item">
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <ProjectActions item={item} />
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
