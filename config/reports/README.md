# Execution reports

The common report layout is `execution.md`. `style.json` selects organization badge slots; the actual theme comes from the organization's `.github/config/badges.json` and its selected theme. Each operation owns its job labels and repair instructions. Artifacts are linked only when available. The final report writes the Actions summary.

The shared resolver and report collectors are installed through the locked `tools.reporting` Git source dependency. All report jobs and generated README builds use that same revision. For local reporting tests, run `node dependencies/packages/core/dependencyLoader/index.ts --only tools.reporting` first.
