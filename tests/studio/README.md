# Studio tests

Run `node tests/studio/build.cjs` from the repository root. Open the generated `build/artifacts/tests/studio/Project.rbxlx` in Studio. Configure mounts in `config/roblox/sourcemap.json`. No Roblox credentials are needed.

## Package-local require aliases

Put `.config.luau` next to the package's `init.luau`. Use the native format `return { luau = { aliases = { Private = "./Private" } } }`. The sourcemap, Studio fixture, and binary release builder use the same file as the `.config` ModuleScript. Keep the file inside the distributed source tree so it travels with the package. A sibling `.luaurc` would make filesystem configuration ambiguous.

Use the alias from source below the package root. Continue using `@self` in the package entry point for its own children. To check a relocation in Studio, insert the built model under a different name inside a nested folder and require its root from a Script. In an internal module with an aliased import, check autocomplete after `require("@` and hover the imported binding to inspect its inferred type.

## Discoverable benchmark workloads

`tests/studio/benchmark/Runner.luau` is a consumer-independent workload dispatcher.
Mount it alongside a folder containing ModuleScripts with names ending in `.bench`.
Each module returns `Name`, `RequiresGameContext`, optional `Phase`, and
`Run(context, evidence)`. The caller owns the runtime context, setup and
teardown, timeouts, scheduling, and evidence schema. The runner discovers in
filename order, validates names and result fields, and executes the selected
phase; it does not infer statistics or hide workload failures. For example:

```luau
return {
    Name = "Scalar",
    RequiresGameContext = false,
    Run = function(context, _evidence)
        return {scalar = context.measureScalar()}
    end,
}
```

Use `Runner.Discover(folder)` and `Runner.Run(benchmarks, context, evidence)`.
Pass the optional phase argument to run only definitions declaring that phase.
Consumers must ensure game-context requirements, runtime and evidence validity.
