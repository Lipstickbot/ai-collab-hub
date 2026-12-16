// The hub's database on a computer or a server: a SQLite file through node:sqlite.
import { DatabaseSync } from "node:sqlite";
import type { SqlDb } from "./store.js";

export function openNodeDb(file: string): SqlDb {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  return db as unknown as SqlDb;
}
