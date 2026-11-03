const fs = require("node:fs");
const path = require("node:path");
const ts = require("../apps/web/node_modules/typescript");
const root = path.resolve(__dirname, "..");
const skip = new Set(["node_modules", "dist", "build", ".react-router", ".git", ".turbo"]);
const roots = [
  "apps/web",
  "apps/admin",
  "apps/space",
  "packages/constants/src",
  "packages/i18n/src/locales",
  "apps/api/templates",
  "apps/api/plane/seeds/data",
];
let changed = 0;
function brand(text) {
  if (/Copyright|Plane Software, Inc\./.test(text)) return text;
  return text.replace(/\bPlane\b/g, "Qwertyqas");
}
function visitFile(file) {
  const original = fs.readFileSync(file, "utf8");
  let result = original;
  if (/\.[cm]?[jt]sx?$/.test(file)) {
    const source = ts.createSourceFile(file, original, ts.ScriptTarget.Latest, true);
    const edits = [];
    function visit(node) {
      if (
        ts.isStringLiteralLike(node) ||
        ts.isJsxText(node) ||
        [ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail].includes(node.kind)
      ) {
        const start = node.getStart(source);
        const text = original.slice(start, node.end);
        const next = brand(text);
        if (text !== next) edits.push({ start, end: node.end, next });
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    for (const edit of edits.toSorted((a, b) => b.start - a.start))
      result = result.slice(0, edit.start) + edit.next + result.slice(edit.end);
  } else if (/\.json$|\.webmanifest$/.test(file)) {
    result = original.replace(/"(?:\\.|[^"\\])*"/g, (token, offset) => {
      if (/^\s*:/.test(original.slice(offset + token.length))) return token;
      const value = JSON.parse(token);
      return brand(value) === value ? token : JSON.stringify(brand(value));
    });
  } else if (file.endsWith(".html")) {
    result = original.split("\n").map(brand).join("\n");
  }
  if (result !== original) {
    fs.writeFileSync(file, result);
    changed++;
  }
}
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name) || entry.isSymbolicLink()) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.[cm]?[jt]sx?$|\.json$|\.html$|\.webmanifest$/.test(file)) visitFile(file);
  }
}
roots.forEach((dir) => walk(path.join(root, dir)));
console.log(`Updated product copy in ${changed} source files; identifiers and copyright notices retained.`);
for (const app of ["web", "admin", "space"]) {
  for (const relative of [
    "public/manifest.json",
    "public/site.webmanifest.json",
    "public/favicon/site.webmanifest",
    "app/assets/favicon/site.webmanifest",
  ]) {
    const file = path.join(root, "apps", app, relative);
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    manifest.name = app === "admin" ? "Qwertyqas Admin" : app === "space" ? "Qwertyqas Publish" : "Qwertyqas";
    manifest.short_name = "Qwertyqas";
    manifest.icons = [{ src: "/qwertyqas-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }];
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  }
}
for (const entry of fs.readdirSync(path.join(root, "apps/api/templates/emails"), {
  recursive: true,
  withFileTypes: true,
})) {
  if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
  const file = path.join(entry.parentPath, entry.name);
  const html = fs.readFileSync(file, "utf8");
  const next = html.replace(/<img\b[^>]*>/gi, (tag) =>
    /(?:media\.docs\.plane\.so|plane-logos)[^"']*logo|logo[^"']*\.plane\.so/i.test(tag) ||
    /src=["'][^"']*\.plane\.so\/[^"']*logo/i.test(tag)
      ? '<span style="font-family:Arial,sans-serif;font-size:24px;font-weight:600">Qwertyqas</span>'
      : tag
  );
  if (next !== html) fs.writeFileSync(file, next);
}
