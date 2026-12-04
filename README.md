# Roblox Scaffold

Roblox-specific downstream template for Luau libraries, packages and Studio plugins. This repository tracks [Template](https://github.com/Kooraseru-Hub/Template); consumers track Roblox-Scaffold in `config/template.json`.

Replace `source/Example.luau`, configure model name and source paths in `config/roblox/build.json`, and configure editor/Studio mounts in `config/roblox/sourcemap.json`. Run `node .vscode/config/luau/generate-sourcemap.cjs` for editor discovery. Install dependencies using `node dependencies/packages/core/dependencyLoader/index.ts`. See [Studio fixtures](tests/studio/README.md).

CI stages RBXM and ZIP artifacts from the selected Git commit, documentation, releases and distribution branches. The model writer supports ModuleScript trees; arbitrary plugin/place formats require additional builders.

Roblox and DevForum publication records are disabled and have no destination IDs. There are no release records. Source automatically publishes the configured GitHub release and generated-branch targets after checks pass. Use Manual for rehearsals, recovery, external publication, and the optional cloud benchmark. Cloudflare previews are opt-in. Configure destinations, credentials and protected environments before enabling publication. See [external publication](config/publishing/EXTERNAL.md).

For opt-in performance comparisons before merging, see [paired PR benchmarks](tests/ci/PR-BENCHMARKS.md).
