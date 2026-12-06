const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

require.extensions[".ts"] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
}).outputText, filename);

exports.loadAppHelpers = (extra = {}) => {
  const source = fs.readFileSync(path.join(__dirname, "../App.tsx"), "utf8");
  const ast = ts.createSourceFile("App.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const cut = source.indexOf("const textScaleFor");
  const declarations = ast.statements.filter((s) => s.end < cut && !ts.isImportDeclaration(s)).map((s) => s.getText(ast)).join("\n");
  const names = ["normalizeData", "schedulesForBike", "emptyData", "buildScheduleAlerts", "buildActivities", "latestOdometerFrom",
    "buildMaintenanceHandoverData", "mergeImportedMaintenanceData", "parseStoredData", "normalizeMaintenanceHandoverData",
    "archiveRecords", "archiveBike", "restoreTrash", "liveTrash", "bikeLockedForHandover", "drivetrainForBike", "alertDueText",
    "protectHandover", "dataForBike", "handoverContentKey"];
  const context = vm.createContext({ ...require("../src/dataSafety.ts"), ...require("../src/recordTools.ts"), ...extra });
  vm.runInContext(ts.transpileModule(declarations, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText +
    `;globalThis.api={${names.join(",")}};`, context);
  return { ...context.api, context, source, ast };
};

exports.loadAppCallback = (name, context, ast) => {
  let declaration;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name) declaration = node.getText(ast);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  if (!declaration) throw new Error(`Missing callback ${name}`);
  vm.runInContext(ts.transpileModule(`const ${declaration}; globalThis.callback = ${name};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 }
  }).outputText, context);
  return context.callback;
};
