"""Resolve the GitHub publication targets approved by the accepted source."""
import json
import os
import tomllib
from pathlib import Path


def resolve(config):
    targets = config.get("github", {}).get("source_publication", {}).get("targets")
    allowed = ("releases", "branches", "pages")
    if not isinstance(targets, list) or not targets or any(item not in allowed for item in targets):
        raise ValueError("github.source_publication.targets must select releases, branches, or pages")
    if len(set(targets)) != len(targets):
        raise ValueError("github.source_publication.targets contains a duplicate")
    return targets


if __name__ == "__main__":
    targets = resolve(tomllib.loads(Path("config/targets.toml").read_text(encoding="utf-8")))
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write("targets=" + json.dumps(targets, separators=(",", ":")) + "\n")
