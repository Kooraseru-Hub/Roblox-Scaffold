# Template

A reusable development workspace for applications, packages, and Luau projects. GitHub Actions runs the pipeline directly; no separate scheduler, generated workflow, or legacy scheduler installation is required.

## Get started

See the [new-package checklist](config/projects/START-HERE.md) for product setup, rulesets, shared credentials, and first-publication verification.

1. Create a repository using [Template](https://github.com/Kooraseru-Hub/Template), clone it, and install Node.js 24 and Git.
2. Run the readiness check and dependency setup:

   ```sh
   node .github/components/quality/setup/readiness.cjs
   node dependencies/packages/core/dependencyLoader/index.ts
   ```

3. Replace the example source and host contracts in `source/`. Remove unused demonstration host contracts and package records; the matrix automatically skips native builds for pure libraries. See the new-package checklist.
4. Run local checks or push a PR:

   ```sh
   node dependencies/packages/checks/preflightChecker/index.ts
   node dependencies/packages/checks/preflightChecker/index.ts --rules
   node dependencies/packages/checks/testSuites/run.cjs
   ```

The example Windows builds use Docker. For local host builds, run `node dependencies/packages/core/dependencyLoader/index.ts --exec luau.lute run .github/components/source/build/run.luau`. Local Actions emulation uses the optional `act` task; hosted Windows tests require their native runners.

## GitHub Actions

- **CI:** read-only checks, host builds and tests, documentation, distribution staging, and a final `CI Required` check.
- **Publish:** select `rehearse`, `releases`, `branches`, `pages`, `storage`, `roblox`, or `devforum` from Run workflow. Rehearsal never writes externally. Real publication requires an explicit selection on the default branch.
- **Maintenance:** validate or reconcile labels and planned milestones.
- **PR Results:** trusted review comments and Cloudflare preview publication from completed CI artifacts. Closing a PR retires its preview.

The shared renderer is pinned independently from [Documentation](https://github.com/Kooraseru-Hub/Documentation); visual parity development and its fixtures live there, not in consumer repositories. Reusable release, branch and documentation preview actions are pinned directly to reviewed commits of [CI-Packages](https://github.com/Kooraseru-Hub/CI-Packages). They are independent packages, not a scheduler.

For real publication, configure a protected `ci-publication` environment restricted to the authored default branch. Pages uses the `github-pages` environment and **Settings → Pages → Source: GitHub Actions**. Cloudflare previews use the separate `ci-preview-cloudflare` environment. Ordinary CI requires no publishing secrets.

## Configuration

| Path | Purpose |
| --- | --- |
| `.github/workflows/` | Native workflow and job definitions |
| `dependencies/dependencies.json` and `dependencies/dependencies.lock` | Workspace tools and pinned dependencies |
| `source/` | Project and host definitions |
| `rules/` | Project-owned rule linter definitions |
| `config/publishing/releases/settings.json` | Shared release settings |
| `releases/` | Version records and release notes |
| `config/branches/` | Generated branch source globs |
| `content/docs/` and `content/images/` | This project's Astro documentation and assets |

Edit the workflow and commands for the consuming project rather than conforming to a protected template layout. The package staging fixtures do not implement a registry-specific publisher.

### Documentation and reports

Configure the shared renderer in `config/publishing/pages/main.json` and `navigation.json`. Authored pages stay in `content/docs/`; repository templates are excluded from the site. The native API index, YAML references and generated release notes demonstrate the same renderer used by Registry. Build locally with:

```sh
node .github/components/documentation/pages/build/run.cjs
```

PR and execution reports use the organization's badge configuration and selected theme. See [report configuration](config/reports/README.md). For optional persistent storage, see [storage setup](config/publishing/storage/README.md).

## Editor and updates

Install [Workbench Bridge](https://github.com/Kooraseru/workbench-bridge) for dependency setup, Preflight and rule diagnostics. Edit `.vscode/config/workflow.json` to customize the commands. Update workspace dependencies with the loader's `--update-lock` option and commit the manifest and lock together.

Check available Template releases using `node .github/components/quality/template-updates/version.cjs`. Updates are advisory; they do not overwrite project files.

See [CI implementation](.github/components/README.md), [workspace dependencies](dependencies/README.md), and [documentation](content/docs/index.md).

The comparison specimens adapt the [Roblox Creator Hub source](https://github.com/Roblox/creator-docs/tree/47ec857d6a0805124d089d3a2f68d970ccbf70d0) under its CC BY 4.0 and MIT licenses. [Attribution and licenses](content/images/reference-sources/ATTRIBUTION.txt).

## Publication configuration contracts

The [schemas directory](schemas/README.md) contains local pinned contracts. New projects can begin authoring a [DevForum topic](content/devforum/main/topic.md) without a topic ID. Its disabled destination configuration is in [config/publishing/devforum/main.json](config/publishing/devforum/main.json). The disabled [Roblox example](config/publishing/roblox/example.json) declares a model source and optional asset ID. Replace the example source path before enabling. These targets are disabled by default. Enable an existing model or first-post destination, then use Publish with the corresponding target. Live external writes require explicit confirmation and a protected default-branch dispatch. See [external publication](config/publishing/EXTERNAL.md). Credentials belong to protected environments or explicitly selected organization secrets, not JSON files.

### Organization credentials and temporary documentation previews

Template now lives at `Kooraseru-Hub/Template`. The automatic same-repository PR preview build is credential-free; the trusted default-branch PR Results workflow deploys the verified artifact to the configured Cloudflare Pages Direct Upload project and retires the alias when the PR closes. Manual branch preview builds use the same upstream Documentation renderer. Consumers share the organization preview project through `config/targets.toml`; the preview publisher scopes aliases and routes by repository identity.

The preview publisher reads organization secret `CLOUDFLARE_PAGES_API_TOKEN` and variable `CLOUDFLARE_ACCOUNT_ID` in its credential-bearing step. The internal Wrangler variable remains `CLOUDFLARE_API_TOKEN`. Give the token access to the intended Pages account. The organization App uses `APP_ID` and `APP_PRIVATE_KEY` through the official pinned `actions/create-github-app-token` action. After successful default-branch CI, a separate trusted job verifies the repository-scoped metadata-only installation token; the official action automatically revokes it at job completion. Inline code reviews use their own repository-scoped App token (Actions read, Contents read, Pull requests write) and recognize the authenticated App slug as well as legacy review threads. PR summaries and preview lifecycle comments intentionally retain `github.token` until the shared preview publisher's ownership handling is migrated together. No App credentials are injected into PR builds. These checks do not configure or delete remote credentials, and do not change live release publication policy.

The same trusted credential check verifies the configured Cloudflare project's public hostname using the new organization token. This is read-only; actual deployment and retirement are exercised by the next same-repo PR lifecycle.
