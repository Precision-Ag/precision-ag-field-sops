"""MkDocs hook: fill the <!-- LIBRARY --> marker in docs/library.md with a live table of
every book (a folder holding index.md plus NN-*.md chapters): chapter count, open
[CONFIRM] count and review status. Generated at build time, so it cannot go stale."""

import re
from pathlib import Path

CHAPTER = re.compile(r"^\d\d-.*\.md$")


def _title(index: Path) -> str:
    text = index.read_text(encoding="utf-8")
    m = re.search(r"^title:\s*(.+)$", text, re.M) or re.search(r"^#\s+(?::[\w-]+:\s*)?(.+)$", text, re.M)
    return m.group(1).strip().strip("\"'") if m else index.parent.name


def _books(docs: Path):
    for index in sorted(docs.rglob("index.md")):
        folder = index.parent
        chapters = sorted(p for p in folder.glob("*.md") if CHAPTER.match(p.name))
        if chapters:
            yield folder, index, chapters


def on_page_markdown(markdown, page, config, files):
    if "<!-- LIBRARY -->" not in markdown:
        return markdown
    docs = Path(config["docs_dir"])
    rows, total_conf = [], 0
    for folder, index, chapters in _books(docs):
        text = [p.read_text(encoding="utf-8") for p in chapters]
        conf = sum(t.count("[CONFIRM") for t in text)
        draft = any("DRAFT" in t for t in text)
        total_conf += conf
        status = "Draft" if draft else ("Needs review" if conf else "Ready")
        rel = folder.relative_to(docs).as_posix()
        section = rel.split("/")[0].replace("-", " ").title()
        rows.append(f"| [{_title(index)}]({rel}/index.md) | {section} | {len(chapters)} | {conf} | {status} |")
    table = "| Book | Section | Chapters | Open CONFIRMs | Status |\n|---|---|---|---|---|\n" + "\n".join(rows)
    note = f"\n\n**{len(rows)} books, {total_conf} open `[CONFIRM]` items.** A `[CONFIRM]` is a step nobody has verified yet.\n"
    return markdown.replace("<!-- LIBRARY -->", table + note)
