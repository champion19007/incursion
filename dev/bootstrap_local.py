"""Create missing local environment files without replacing existing settings."""

from pathlib import Path
import os
import secrets
import subprocess


ROOT = Path(__file__).resolve().parents[1]


def main():
    if os.name == "nt":
        link = ROOT / "packages/i18n/locales"
        target = ROOT / "packages/i18n/src/locales"
        if (
            link.is_file()
            and not link.is_symlink()
            and link.read_text().strip() == "src/locales"
        ):
            link.unlink()
        if not link.exists():
            subprocess.run(
                ["cmd", "/c", "mklink", "/J", str(link), str(target)], check=True
            )
        if link.is_junction():
            subprocess.run(
                ["git", "update-index", "--skip-worktree", "packages/i18n/locales"],
                cwd=ROOT,
                check=True,
            )
    for relative in (
        "",
        "apps/api",
        "apps/web",
        "apps/admin",
        "apps/space",
        "apps/live",
    ):
        directory = ROOT / relative
        target = directory / ".env"
        if target.exists():
            print(f"Keeping {target.relative_to(ROOT)}")
            continue
        content = (directory / ".env.example").read_text(encoding="utf-8")
        if relative == "apps/api":
            content += f'\nSECRET_KEY="{secrets.token_urlsafe(48)}"\n'
        target.write_text(content, encoding="utf-8", newline="\n")
        print(f"Created {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
