"""Turn an uploaded document into raw Markdown + extracted images for /ingest.

Usage:  python tools/ingest/convert.py <input-file> <out-dir>

Writes <out-dir>/<stem>.raw.md and any images to <out-dir>/img/.
This is a mechanical first pass only. It does NOT decide chapters, steps or
safety content. That judgement happens in /ingest, under CLAUDE.md rules.
Supports .docx .pdf .pptx .md .txt and images (copied through).
"""
import re
import shutil
import sys
from pathlib import Path


def docx_to_md(src: Path, out: Path) -> str:
    import mammoth
    from markdownify import markdownify

    img_dir = out / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    counter = {"n": 0}

    def save_image(image):
        counter["n"] += 1
        ext = (image.content_type.split("/")[-1] or "png").replace("jpeg", "jpg")
        name = f"{src.stem}-{counter['n']:02d}.{ext}".replace(" ", "-").lower()
        with image.open() as fh:
            (img_dir / name).write_bytes(fh.read())
        return {"src": f"img/{name}"}

    with src.open("rb") as fh:
        html = mammoth.convert_to_html(fh, convert_image=mammoth.images.img_element(save_image)).value
    return markdownify(html, heading_style="ATX", bullets="-")


def pdf_to_md(src: Path, out: Path) -> str:
    import fitz

    doc = fitz.open(src)
    img_dir = out / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    parts = []
    for i, page in enumerate(doc, 1):
        parts.append(f"<!-- page {i} -->\n{page.get_text('text').strip()}")
        for j, info in enumerate(page.get_images(full=True), 1):
            pix = fitz.Pixmap(doc, info[0])
            if pix.width < 120 or pix.height < 120:
                continue  # skip icons and rules
            if pix.n - pix.alpha >= 4:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            name = f"{src.stem}-p{i:02d}-{j}.png".replace(" ", "-").lower()
            pix.save(img_dir / name)
            parts.append(f"![page {i} image](img/{name})")
    return "\n\n".join(parts)


def pptx_to_md(src: Path, out: Path) -> str:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE

    img_dir = out / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    prs = Presentation(src)
    parts = []
    for i, slide in enumerate(prs.slides, 1):
        parts.append(f"## Slide {i}")
        for k, shape in enumerate(slide.shapes, 1):
            if shape.has_text_frame and shape.text_frame.text.strip():
                parts.append(shape.text_frame.text.strip())
            elif shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
                ext = shape.image.ext
                name = f"{src.stem}-s{i:02d}-{k}.{ext}".replace(" ", "-").lower()
                (img_dir / name).write_bytes(shape.image.blob)
                parts.append(f"![slide {i}](img/{name})")
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame.text.strip():
            parts.append(f"> Speaker notes: {slide.notes_slide.notes_text_frame.text.strip()}")
    return "\n\n".join(parts)


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower()
    if ext == ".docx":
        md = docx_to_md(src, out)
    elif ext == ".pdf":
        md = pdf_to_md(src, out)
    elif ext == ".pptx":
        md = pptx_to_md(src, out)
    elif ext in (".md", ".txt"):
        md = src.read_text(encoding="utf-8", errors="replace")
    elif ext in (".png", ".jpg", ".jpeg"):
        (out / "img").mkdir(parents=True, exist_ok=True)
        shutil.copy(src, out / "img" / src.name.replace(" ", "-").lower())
        print(f"copied image {src.name}")
        return 0
    else:
        print(f"unsupported type {ext} (xlsx needs a manual look)")
        return 1
    md = re.sub(r"\n{3,}", "\n\n", md).strip() + "\n"
    target = out / f"{src.stem}.raw.md"
    target.write_text(md, encoding="utf-8")
    print(f"wrote {target} ({len(md)} chars)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
