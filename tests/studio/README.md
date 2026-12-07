# Studio tests

Run `node tests/studio/build.cjs` from the repository root. Open the generated `build/artifacts/tests/studio/Project.rbxlx` in Studio. Configure mounts in `config/roblox/sourcemap.json`. No Roblox credentials are needed.

## Package-local require aliases

Put `.config.luau` next to the package's `init.luau`. Use the native format `return { luau = { aliases = { Private = "./Private" } } }`. The sourcemap, Studio fixture, and binary release builder use the same file as the `.config` ModuleScript. Keep the file inside the distributed source tree so it travels with the package. A sibling `.luaurc` would make filesystem configuration ambiguous.

Use the alias from source below the package root. Continue using `@self` in the package entry point for its own children. To check a relocation in Studio, insert the built model under a different name inside a nested folder and require its root from a Script. In an internal module with an aliased import, check autocomplete after `require("@` and hover the imported binding to inspect its inferred type.
