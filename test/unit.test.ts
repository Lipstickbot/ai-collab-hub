import { test } from "node:test";
import assert from "node:assert/strict";
import { unifiedDiff, diffStats } from "../src/diff.js";
import { Ignore } from "../src/ignore.js";
import { normalizePath } from "../src/api.js";

test("unifiedDiff shows changed lines with context", () => {
  const a = "one\ntwo\nthree\nfour\n";
  const b = "one\nTWO\nthree\nfour\nfive\n";
  const d = unifiedDiff(a, b, "f.txt");
  assert.match(d, /^--- a\/f.txt\n\+\+\+ b\/f.txt\n@@ /);
  assert.match(d, /-two\n\+TWO/);
  assert.match(d, /\+five/);
  assert.equal(unifiedDiff(a, a), "");
  assert.deepEqual(diffStats(a, b), { added: 2, removed: 1 });
  assert.deepEqual(diffStats("", "x\ny"), { added: 2, removed: 0 });
});

test("Ignore follows gitignore rules and always protects secrets", () => {
  const ig = new Ignore(["build/", "*.log", "/root-only.txt", "docs/**/draft.md", "!keep.log", "!.env"]);
  assert.ok(ig.ignores("node_modules/x/index.js"));
  assert.ok(ig.ignores(".git/HEAD"));
  assert.ok(ig.ignores("build/out.js"));
  assert.ok(ig.ignores("a/build/out.js"));
  assert.ok(!ig.ignores("build.ts"));
  assert.ok(ig.ignores("logs/today.log"));
  assert.ok(!ig.ignores("keep.log"));
  assert.ok(ig.ignores("root-only.txt"));
  assert.ok(!ig.ignores("sub/root-only.txt"));
  assert.ok(ig.ignores("docs/a/b/draft.md"));
  assert.ok(ig.ignores("docs/draft.md"));
  assert.ok(ig.ignores("src/app.ts.conflict-bob-20260101T1200"));
  assert.ok(!ig.ignores("src/app.ts"));
});

test("Ignore.forFolder re-applies default ignores after project files", () => {
  // simulate: project .gitignore tries to un-ignore .env
  const ig = new Ignore(["!.env"]);
  ig.add([".env"]);
  assert.ok(ig.ignores(".env"));
});

test("normalizePath rejects escapes", () => {
  assert.equal(normalizePath("./src//a.ts"), "src/a.ts");
  assert.equal(normalizePath("\\src\\a.ts"), "src/a.ts");
  assert.throws(() => normalizePath("../etc/passwd"));
  assert.throws(() => normalizePath("a/../../b"));
  assert.throws(() => normalizePath("/"));
});
