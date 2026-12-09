import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

/**
 * A minimal stand-in for the D1 binding backed by node:sqlite. It covers the
 * calls the Worker makes: prepare/bind/all/first/run and batch (atomic).
 */
class FakeStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  bind(...params: unknown[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, params);
  }

  private args(): SQLInputValue[] {
    return this.params as SQLInputValue[];
  }

  async all<T>(): Promise<{ results: T[]; success: true }> {
    return { results: this.allSync<T>(), success: true };
  }

  allSync<T>(): T[] {
    return this.db.prepare(this.sql).all(...this.args()) as T[];
  }

  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.args()) as T | undefined) ?? null;
  }

  async run(): Promise<{ success: true }> {
    this.runSync();
    return { success: true };
  }

  runSync(): void {
    this.db.prepare(this.sql).run(...this.args());
  }
}

export class FakeD1 {
  readonly sqlite = new DatabaseSync(":memory:");

  constructor() {
    const dir = join(import.meta.dirname, "..", "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      this.sqlite.exec(readFileSync(join(dir, file), "utf8"));
    }
  }

  prepare(sql: string): FakeStatement {
    return new FakeStatement(this.sqlite, sql);
  }

  async batch(statements: FakeStatement[]): Promise<{ success: true }[]> {
    this.sqlite.exec("BEGIN");
    try {
      for (const s of statements) s.runSync();
      this.sqlite.exec("COMMIT");
    } catch (err) {
      this.sqlite.exec("ROLLBACK");
      throw err;
    }
    return statements.map(() => ({ success: true }));
  }

  asD1(): D1Database {
    return this as unknown as D1Database;
  }
}
