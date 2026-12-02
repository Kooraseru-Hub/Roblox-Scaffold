"use strict";
const path = require("node:path");

// The generated DataModel, not a project-specific list, owns Roblox membership.
function mountedSources(map, root) {
    if (!map || map.className !== "DataModel") throw new Error("Expected a DataModel sourcemap");
    const sources = new Set();
    function visit(node) {
        for (const file of node.filePaths || []) {
            if (typeof file !== "string" || path.isAbsolute(file)) throw new Error("Invalid mounted source");
            const absolute = path.resolve(root, file);
            const relative = path.relative(root, absolute);
            if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) throw new Error("Mounted source escapes workspace");
            if (node.className === "ModuleScript" && file.endsWith(".luau")) sources.add(absolute);
        }
        for (const child of node.children || []) visit(child);
    }
    visit(map);
    return sources;
}

// Luau LSP's GNU formatter appends the virtual DataModel path to its
// physical source path. CI must match the physical path, not the display label.
function diagnosticSource(file) {
    return file.replace(/(\.luau) \[game\/[^\r\n]*\]$/, "$1");
}

module.exports = { mountedSources, diagnosticSource };
