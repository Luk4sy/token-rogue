import path from "node:path";
import ts from "typescript";

const allowed = {
  contract: [],
  data: ["contract"],
  engine: ["contract"],
  sim: ["contract", "data", "engine"],
  render: ["contract"],
  audio: ["contract"],
  ui: ["contract"],
};
const pure = new Set(["engine", "data", "sim"]);
const banned = new Set([
  "Date", "performance", "requestAnimationFrame", "setTimeout", "setInterval",
  "crypto", "globalThis", "window", "document",
]);
const entries = new Set(["engine", "data", "render", "audio", "ui"]);

function moduleOf(file) {
  const parts = file.split(path.sep);
  if (parts[0] === "sim") return "sim";
  if (parts[0] === "src") return parts[1];
}

function allowedImport(owner, file, specifier) {
  if (!specifier.startsWith(".") && !path.isAbsolute(specifier)) {
    // 表现层需要 React、Pixi 等外部依赖。
    return owner !== "contract" && !pure.has(owner);
  }
  const target = path.relative(process.cwd(), path.resolve(path.dirname(file), specifier));
  const dependency = moduleOf(target);
  if (owner === "contract") return false;
  if (owner === dependency) return true;
  if (owner !== "app" && !allowed[owner]?.includes(dependency)) return false;
  if ((owner === "app" || owner === "sim") && entries.has(dependency)) {
    const base = path.join("src", dependency);
    return target === base || /^index(?:\.[jt]sx?)?$/.test(path.relative(base, target));
  }
  return true;
}

function importSource(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
    return node.arguments[0];
  }
}

function forbidden(node) {
  if (ts.isIdentifier(node) && banned.has(node.text)) {
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) return;
    if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) && parent.name === node) return;
    return node.text;
  }
  if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      ts.isIdentifier(node.expression) && node.expression.text === "Math") {
    const key = ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
    if (key.text === "random") return "Math.random";
  }
  if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.initializer) &&
      node.initializer.text === "Math" && ts.isObjectBindingPattern(node.name) &&
      node.name.elements.some(e => (e.propertyName ?? e.name).text === "random")) {
    return "Math.random";
  }
}

function check(file) {
  const owner = moduleOf(file);
  const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest, true);
  const test = /\.test\.tsx?$/.test(file);
  function report(node, message) {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    console.error(file + ":" + (line + 1) + ":" + (character + 1), message);
    process.exitCode = 1;
  }
  function visit(node) {
    const spec = importSource(node);
    if (!test && spec && (!ts.isStringLiteralLike(spec) || !allowedImport(owner, file, spec.text))) {
      report(spec, "不允许导入 " + spec.getText(source));
    }
    if (pure.has(owner)) {
      const api = forbidden(node);
      if (api) report(node, "禁用 API " + api);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

for (const root of ["src", "sim"]) {
  for (const file of ts.sys.readDirectory(root, [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"])) {
    check(file);
  }
}
