"""Update product wording without renaming Python modules or webhook headers."""

from pathlib import Path
import io
import re
import tokenize

root = Path(__file__).resolve().parents[1]
changed = 0
for path in (root / "apps/api/plane").rglob("*.py"):
    if (
        "migrations" in path.parts
        or "tests" in path.parts
        or path.name == "workspace.py"
    ):
        continue
    source = path.read_text(encoding="utf-8")
    tokens = []
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        value = token.string
        if token.type == tokenize.STRING and not re.search(
            r"Copyright|Plane Software|X-Plane-", value
        ):
            value = re.sub(r"\bPlane\b", "Qwertyqas", value)
            value = value.replace(
                "Team Qwertyqas <team@mailer.plane.so>",
                "Qwertyqas <noreply@example.test>",
            )
        tokens.append(token._replace(string=value))
    result = tokenize.untokenize(tokens)
    if result != source:
        path.write_text(result, encoding="utf-8", newline="\n")
        changed += 1
print(f"Updated product wording in {changed} backend files.")
