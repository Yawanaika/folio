import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDb } from "./client";
import { runMigrations } from "./migrate";
import { openDatabase } from "./open";
import { category, imagebedSetting, post, postLink, postTag, siteSetting, tag } from "./schema";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("SQLite migrations & FTS5 foundation", () => {
  it("applies initial migration idempotently and creates all core tables", () => {
    const sqlite = openDatabase(":memory:");
    try {
      const first = runMigrations(sqlite);
      expect(first.applied).toContain("0000_initial.sql");
      expect(first.alreadyApplied).toEqual([]);

      const second = runMigrations(sqlite);
      expect(second.applied).toEqual([]);
      expect(second.alreadyApplied).toContain("0000_initial.sql");

      const tables = (
        sqlite
          .prepare(
            `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
          )
          .all() as Array<{ name: string }>
      ).map((row) => row.name);

      const expectedTables = [
        "__migrations",
        "user",
        "category",
        "tag",
        "post",
        "post_tag",
        "post_draft",
        "post_revision",
        "post_link",
        "like_record",
        "post_view",
        "media",
        "imagebed_setting",
        "site_setting",
        "audit_log",
        "post_search",
      ];
      for (const tableName of expectedTables) {
        expect(tables).toContain(tableName);
      }

      const db = createDb(sqlite);
      const imagebedRows = db.select().from(imagebedSetting).all();
      expect(imagebedRows).toHaveLength(1);
      expect(imagebedRows[0]?.id).toBe(1);
      expect(imagebedRows[0]?.enabled).toBe(false);

      const siteRows = db.select().from(siteSetting).all();
      expect(siteRows.length).toBeGreaterThanOrEqual(4);
    } finally {
      sqlite.close();
    }
  });

  it("rejects modified migration files via SHA-256 verification", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-mig-"));
    tempDirs.push(dir);
    const migFile = path.join(dir, "0001_test.sql");
    fs.writeFileSync(migFile, 'CREATE TABLE "demo" ("id" INTEGER PRIMARY KEY);');

    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite, dir);
      fs.writeFileSync(
        migFile,
        'CREATE TABLE "demo" ("id" INTEGER PRIMARY KEY, "x" TEXT);',
      );
      expect(() => runMigrations(sqlite, dir)).toThrow(/has changed/);
    } finally {
      sqlite.close();
    }
  });

  it("enforces foreign keys, cascading deletes, and digital garden backlinks", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      const [cat] = db
        .insert(category)
        .values({ name: "Engineering", slug: "engineering" })
        .returning()
        .all();
      const [tg] = db
        .insert(tag)
        .values({ name: "SQLite", slug: "sqlite" })
        .returning()
        .all();
      const [p1] = db
        .insert(post)
        .values({
          kind: "post",
          title: "SQLite Architecture",
          slug: "sqlite-architecture",
          categoryId: cat!.id,
          status: "published",
        })
        .returning()
        .all();
      const [p2] = db
        .insert(post)
        .values({
          kind: "note",
          maturity: "seedling",
          title: "WAL Notes",
          slug: "wal-notes",
          status: "published",
        })
        .returning()
        .all();

      db.insert(postTag).values({ postId: p1!.id, tagId: tg!.id }).run();
      db.insert(postLink)
        .values({ sourcePostId: p2!.id, targetPostId: p1!.id })
        .run();

      sqlite.prepare('DELETE FROM "post" WHERE "id" = ?').run(p1!.id);

      expect(db.select().from(postTag).all()).toEqual([]);
      expect(db.select().from(postLink).all()).toEqual([]);

      const fkViolations = sqlite.prepare("PRAGMA foreign_key_check").all();
      expect(fkViolations).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("keeps FTS5 trigram search index synced across insert, update, and delete", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);

      const [inserted] = db
        .insert(post)
        .values({
          kind: "post",
          title: "数字花园与极简博客架构",
          summary: "基于 TypeScript 与 SQLite WAL 的单体方案",
          content: "使用 FTS5 trigram 实现中文子串全文检索。",
          slug: "digital-garden-architecture",
          status: "published",
        })
        .returning()
        .all();

      const hitCjk = sqlite
        .prepare(
          'SELECT rowid FROM "post_search" WHERE "post_search" MATCH ?',
        )
        .all('"数字花园"') as Array<{ rowid: number }>;
      expect(hitCjk.map((r) => r.rowid)).toEqual([inserted!.id]);

      const hitLatin = sqlite
        .prepare(
          'SELECT rowid FROM "post_search" WHERE "post_search" MATCH ?',
        )
        .all('"TypeScript"') as Array<{ rowid: number }>;
      expect(hitLatin.map((r) => r.rowid)).toEqual([inserted!.id]);

      sqlite
        .prepare('UPDATE "post" SET "title" = ? WHERE "id" = ?')
        .run("全新的写作体验", inserted!.id);

      const oldHit = sqlite
        .prepare(
          'SELECT rowid FROM "post_search" WHERE "post_search" MATCH ?',
        )
        .all('"数字花园"');
      expect(oldHit).toEqual([]);

      const newHit = sqlite
        .prepare(
          'SELECT rowid FROM "post_search" WHERE "post_search" MATCH ?',
        )
        .all('"写作体验"') as Array<{ rowid: number }>;
      expect(newHit.map((r) => r.rowid)).toEqual([inserted!.id]);

      sqlite.prepare('DELETE FROM "post" WHERE "id" = ?').run(inserted!.id);
      const afterDelete = sqlite
        .prepare(
          'SELECT rowid FROM "post_search" WHERE "post_search" MATCH ?',
        )
        .all('"写作体验"');
      expect(afterDelete).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("avoids FTS5 rebuilds on view/like updates and indexes site_visit(visitor_key)", () => {
    const sqlite = openDatabase(":memory:");
    try {
      runMigrations(sqlite);
      const db = createDb(sqlite);
      const inserted = db
        .insert(post)
        .values({
          title: "SQLite 写放大回归验证",
          slug: "fts-trigger-scope-test",
          content: "这是一篇用于验证 FTS5 触发器不会在 views/likes 更新时重建的长文内容",
          status: "published",
        })
        .returning()
        .get()!;

      const beforeChanges = (
        sqlite.prepare("SELECT total_changes() AS c").get() as { c: number }
      ).c;
      sqlite
        .prepare('UPDATE "post" SET "views" = "views" + 1 WHERE "id" = ?')
        .run(inserted.id);
      const afterChanges = (
        sqlite.prepare("SELECT total_changes() AS c").get() as { c: number }
      ).c;
      // Only the 1 post row changes; FTS5 shadow tables are untouched.
      expect(afterChanges - beforeChanges).toBe(1);

      const plan = sqlite
        .prepare(
          'EXPLAIN QUERY PLAN SELECT "id" FROM "site_visit" WHERE "visitor_key" = ? LIMIT 1',
        )
        .all("visitor-abc") as Array<{ detail: string }>;
      expect(
        plan.some((step) => step.detail.includes("idx_site_visit_visitor")),
      ).toBe(true);
    } finally {
      sqlite.close();
    }
  });
});
