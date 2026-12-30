// Node tests for Freya IDE pure logic.
// Reads index.html, extracts the block between // ===PURE-START=== and
// // ===PURE-END===, evals it, and asserts on globalThis.FreyaIdeLogic.
// Run: node test.mjs   (from web/, or anywhere — path is relative to this file)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(here, "index.html"), "utf8");

const start = html.indexOf("// ===PURE-START===");
const end = html.indexOf("// ===PURE-END===");
assert.ok(start >= 0 && end > start, "pure-logic markers not found in index.html");
const block = html.slice(start, end);
eval(block);
const L = globalThis.FreyaIdeLogic;
assert.ok(L, "FreyaIdeLogic was not assigned");

let passed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log("  ok  " + name); }
  catch (e) { console.error("FAIL  " + name + "\n      " + e.message); process.exitCode = 1; }
}

console.log("semver");
check("parse basic + v-prefix", () => {
  assert.deepEqual(L.parseSemver("v1.2.3"), { major: 1, minor: 2, patch: 3, pre: [] });
  assert.deepEqual(L.parseSemver("1.0"), { major: 1, minor: 0, patch: 0, pre: [] });
  assert.equal(L.parseSemver("nonsense"), null);
  assert.equal(L.parseSemver(""), null);
});
check("compare ordering", () => {
  assert.equal(L.compareSemver("1.0", "1.0.0"), 0);
  assert.equal(L.compareSemver("1.1", "1.0"), 1);
  assert.equal(L.compareSemver("1.0", "2.0"), -1);
  assert.equal(L.compareSemver("v1.0.1", "1.0.0"), 1);
  assert.equal(L.compareSemver("1.10.0", "1.9.9"), 1); // numeric, not lexical
});
check("prerelease sorts below release", () => {
  assert.equal(L.compareSemver("1.0.0-beta", "1.0.0"), -1);
  assert.equal(L.compareSemver("1.0.0", "1.0.0-beta"), 1);
  assert.equal(L.compareSemver("1.0.0-alpha.1", "1.0.0-alpha.beta"), -1);
  assert.equal(L.compareSemver("1.0.0-alpha", "1.0.0-alpha.1"), -1);
});
check("isNewerVersion vs app 1.0", () => {
  assert.equal(L.isNewerVersion("1.1", "1.0"), true);
  assert.equal(L.isNewerVersion("v2.0.0", "1.0"), true);
  assert.equal(L.isNewerVersion("1.0", "1.0"), false);
  assert.equal(L.isNewerVersion("0.9", "1.0"), false);
  assert.equal(L.isNewerVersion("garbage", "1.0"), false);
});

console.log("base64 UTF-8");
check("roundtrip ascii + unicode + emoji + CJK", () => {
  for (const s of ["hello", "", "héllo wörld — ünïcode", "中文测试 · 日本語 · 한국어",
                   "emoji 🚀🎉 and\nnewlines\t+ tabs", "𝕳𝖊𝖑𝖑𝖔 surrogate pairs"]) {
    assert.equal(L.b64DecodeUtf8(L.b64EncodeUtf8(s)), s, JSON.stringify(s));
  }
});
check("known vector + whitespace-tolerant decode (GitHub wraps lines)", () => {
  assert.equal(L.b64EncodeUtf8("hello"), "aGVsbG8=");
  assert.equal(L.b64DecodeUtf8("aGVs\nbG8=\n"), "hello");
  assert.equal(L.b64DecodeUtf8(L.b64EncodeUtf8("中文")), "中文");
});
check("large string roundtrip (chunked encode)", () => {
  const big = "x".repeat(200000) + "中文".repeat(5000);
  assert.equal(L.b64DecodeUtf8(L.b64EncodeUtf8(big)), big);
});

console.log("extension -> mode");
check("required modes", () => {
  assert.equal(L.modeForPath("a/b.js").mode, "javascript");
  assert.deepEqual(L.modeForPath("a.ts").mode, { name: "javascript", typescript: true });
  assert.equal(L.modeForPath("index.html").mode, "htmlmixed");
  assert.equal(L.modeForPath("style.css").mode, "css");
  assert.equal(L.modeForPath("Main.java").mode, "text/x-java");
  assert.deepEqual(L.modeForPath("data.json").mode, { name: "javascript", json: true });
  assert.equal(L.modeForPath("README.md").mode, "markdown");
});
check("labels + fallbacks + case-insensitive", () => {
  assert.equal(L.modeForPath("x.JS").lang, "JavaScript");
  assert.equal(L.modeForPath("x.json").lang, "JSON");
  assert.equal(L.modeForPath("LICENSE").mode, null);
  assert.equal(L.modeForPath("archive.tar.gz").lang, "Plain text");
  assert.equal(L.extOf("a/b.test.js"), "js");
  assert.equal(L.extOf(".gitignore"), "");
  assert.equal(L.isProbablyBinary("icon.png"), true);
  assert.equal(L.isProbablyBinary("app.js"), false);
});

console.log("tree building");
check("nested dirs, dirs-first alphabetical, dedupe", () => {
  const tree = L.buildTree([
    "src/app.js", "README.md", "src/util/helpers.js", "src/app.js",
    "index.html", "src/style.css", "docs/guide.md"
  ]);
  assert.deepEqual(tree.map(n => n.name), ["docs", "src", "index.html", "README.md"]);
  const src = tree.find(n => n.name === "src");
  assert.equal(src.type, "dir");
  assert.deepEqual(src.children.map(n => n.name), ["util", "app.js", "style.css"]);
  assert.equal(src.children[0].children[0].path, "src/util/helpers.js");
  assert.equal(src.children[1].type, "file");
});
check("empty / junk input", () => {
  assert.deepEqual(L.buildTree([]), []);
  assert.deepEqual(L.buildTree(null), []);
  assert.deepEqual(L.buildTree(["", "/"]).length, 0);
  assert.equal(L.buildTree(["/a.js"])[0].path, "a.js");
});

console.log("device presets");
check("required devices present with exact sizes", () => {
  const by = id => L.deviceById(id);
  assert.deepEqual([by("flip7").width, by("flip7").height], [360, 880]);
  assert.deepEqual([by("tab-land").width, by("tab-land").height], [1600, 1000]);
  assert.deepEqual([by("tab-port").width, by("tab-port").height], [1000, 1600]);
  assert.deepEqual([by("pixel8").width, by("pixel8").height], [412, 915]);
  assert.deepEqual([by("phone").width, by("phone").height], [390, 844]);
  assert.deepEqual([by("tablet").width, by("tablet").height], [1280, 800]);
  assert.equal(L.deviceById("nope").id, "flip7"); // fallback
});
check("previewScale fits, never upscales", () => {
  const flip = L.deviceById("flip7");
  assert.equal(L.previewScale(flip, 2000, 2000), 1);
  const s = L.previewScale(flip, 388, 908, 28); // exactly device + pad
  assert.ok(Math.abs(s - 1) < 1e-9, "s=" + s);
  const half = L.previewScale(L.deviceById("tab-land"), 828, 2000, 28);
  assert.ok(Math.abs(half - 0.5) < 1e-9, "half=" + half);
  assert.ok(L.previewScale(flip, 0, 0) > 0); // degenerate stage stays positive
});

console.log("theme / accent / settings");
check("themeData maps to CodeMirror themes", () => {
  assert.equal(L.themeData({ theme: "dark" }).cmTheme, "darcula");
  assert.equal(L.themeData({ theme: "light" }).cmTheme, "idea");
  assert.equal(L.themeData({ theme: "bogus" }).theme, "dark");
  assert.equal(L.themeData({}).accent, L.ACCENTS[0]);
});
check("accent validation + soft rgba", () => {
  assert.equal(L.isValidAccent("#7c6cf0"), true);
  assert.equal(L.isValidAccent("red"), false);
  assert.equal(L.isValidAccent("#12345"), false);
  assert.equal(L.accentSoft("#7c6cf0"), "rgba(124,108,240,0.18)");
  assert.equal(L.accentSoft("junk"), "rgba(124,108,240,.18)");
  assert.equal(L.themeData({ accent: "junk" }).accent, L.ACCENTS[0]);
});
check("normalizeSettings clamps + defaults", () => {
  const d = L.normalizeSettings({});
  assert.equal(d.theme, "dark"); assert.equal(d.fontSize, 14); assert.equal(d.tabSize, 2);
  const n = L.normalizeSettings({ theme: "neon", fontSize: 99, tabSize: 3,
                                  device: "nope", rightPane: "nope", accent: "x" });
  assert.equal(n.theme, "dark"); assert.equal(n.fontSize, 28); assert.equal(n.tabSize, 2);
  assert.equal(n.device, "flip7"); assert.equal(n.rightPane, "preview");
  const k = L.normalizeSettings({ theme: "light", fontSize: 16, tabSize: 4, wordWrap: 1 });
  assert.equal(k.theme, "light"); assert.equal(k.fontSize, 16);
  assert.equal(k.tabSize, 4); assert.equal(k.wordWrap, true);
});

console.log("misc pure helpers");
check("escapeHtml", () => {
  assert.equal(L.escapeHtml('<a href="x">&\'</a>'),
               "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  assert.equal(L.escapeHtml(null), "");
});
check("checkProblems JSON", () => {
  assert.deepEqual(L.checkProblems("a.json", '{"ok":true}'), []);
  assert.equal(L.checkProblems("a.json", "{nope")[0].severity, "error");
  assert.deepEqual(L.checkProblems("a.js", "const x = 1;"), []);
});

console.log("\n" + passed + " checks passed" + (process.exitCode ? " (with failures above)" : ""));
