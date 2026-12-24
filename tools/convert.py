#!/usr/bin/env python3
"""Convert content/<entry>/index.md (Hugo TOML front matter) to 2005-style static pages.

Page layout (per entry):
  # <title>

  *Praha, <date in Czech genitive>*

  Autor: <name>            (line omitted entirely when author empty)

  <body text>

  ![caption](_N.file.ext)   (each image in its own spot; caption below from popisky[N])

Rules:
  - title from front matter `title`
  - date from front matter `date`, printed in Czech genitive
  - author printed only when non-empty
  - body keeps prose paragraphs; drops {{ galerie() }}, **Odkazy:**/**Links:** blocks,
    markdown link-reference definitions and dangling link-reference list lines
  - the leading date line inside the body ("Praha, ... -"/"Praha, ... –") is removed
  - image _N.name.ext -> caption popisky[N-1]; each image gets its own paragraph slot
  - images are distributed between paragraphs (one per slot near/after the middle)
  - site heading "# Blog Czech Space Office" is NOT emitted per page (handled once elsewhere)

Output: <year>/<YYYY-MM-DD>.<slug>.md (slug without date prefix) with assets copied alongside.
Czech (.cs) and English (.en) entries share year folders, sorted chronologically.
"""
import os, re, sys, shutil, glob

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(BASE, "content")

MONTHS_CZ = {
    1: "ledna", 2: "února", 3: "března", 4: "dubna", 5: "května", 6: "června",
    7: "července", 8: "srpna", 9: "září", 10: "října", 11: "listopadu", 12: "prosince",
}
IMG_EXT = (".jpg", ".jpeg", ".png", ".gif")


def parse_front_matter(text):
    """Split TOML front matter between +++ markers. Return (meta dict, body)."""
    if not text.startswith("+++"):
        return {}, text
    end = text.find("\n+++", 3)
    if end == -1:
        return {}, text
    fm = text[3:end].strip("\n")
    body = text[end + 4:].lstrip("\n")
    meta = {}
    for line in fm.splitlines():
        m = re.match(r'^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$', line)
        if m:
            key, val = m.group(1), m.group(2).strip()
            if key not in meta:
                if val.startswith('"') and val.endswith('"'):
                    meta[key] = val[1:-1]
                else:
                    meta[key] = val
    if not meta.get("author"):
        ma = re.search(r'^author\s*=\s*"([^"]*)"', fm, re.M)
        if ma:
            meta["author"] = ma.group(1)
    mp = re.search(r'^popisky\s*=\s*\[(.*?)\]', fm, re.M | re.S)
    if mp:
        meta["popisky"] = re.findall(r'"([^"]*)"', mp.group(1))
    return meta, body


def czech_date(date_str):
    m = re.match(r'(\d{4})-(\d{2})-(\d{2})', date_str)
    if not m:
        return date_str
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return f"{d}. {MONTHS_CZ.get(mo, '')} {y}"


DATE_LINE_RE = re.compile(
    r'^\s*(Praha|Prague|Brno)?\s*,?\s*\d{1,2}\.?\s+[A-Za-zÁ-ž0-9]+(?:\.?\s*,?\s*\d{4})?\s*[–\-—:]\s*',
    re.I)


def strip_leading_dateline(text):
    """Remove a leading 'Praha, 2. listopadu - ...' / 'Prague, 6 April 2009 – ...' dateline."""
    return DATE_LINE_RE.sub("", text, count=1).lstrip()


def clean_body(body):
    """Strip gallery shortcode, link lines, link reference defs; keep prose only."""
    lines = body.splitlines()
    out = []
    for ln in lines:
        s = ln.strip()
        if s.lower() == "{{ galerie() }}":
            continue
        if re.match(r'^\*\*(Odkazy|Links):?\*\*$', s, re.I):
            continue
        if re.match(r'^\[[^\]]+\]:\s*\S+', s):
            continue
        if re.match(r'^\[[^\]]+\]$', s):
            continue
        out.append(ln)
    text = "\n".join(out)
    text = re.sub(r'\n{3,}', '\n\n', text).strip()
    return strip_leading_dateline(text)


def paragraphs(text):
    return [p.strip() for p in re.split(r'\n\s*\n', text) if p.strip()]


def image_index(fn):
    m = re.match(r'_(\d+)\.', fn)
    return int(m.group(1)) if m else None


def find_images(entry_dir):
    files = [f for f in os.listdir(entry_dir) if f.lower().endswith(IMG_EXT)]
    files.sort(key=lambda fn: (image_index(fn) if image_index(fn) is not None else 999, fn))
    return files


def caption_for(img, caps):
    idx = image_index(img)
    if idx is not None and 1 <= idx <= len(caps):
        return caps[idx - 1]
    return ""


def build_page(entry_dir):
    name = os.path.basename(entry_dir.rstrip("/"))
    with open(os.path.join(entry_dir, "index.md"), encoding="utf-8") as f:
        raw = f.read()
    meta, body = parse_front_matter(raw)
    return {
        "name": name,
        "date": meta.get("date", ""),
        "title": meta.get("title", "") or name,
        "author": meta.get("author", "") or "",
        "caps": meta.get("popisky", []),
        "paras": paragraphs(clean_body(body)),
        "images": find_images(entry_dir),
        "entry_dir": entry_dir,
    }


def render(page):
    out = []
    out.append("# " + page["title"])
    out.append("")
    out.append("*Praha, " + czech_date(page["date"]) + "*")
    out.append("")
    if page["author"].strip():
        out.append("Autor: " + page["author"])
        out.append("")
    else:
        out.append("")  # keep blank line separating header from body even without author
    paras = page["paras"]
    images = page["images"]
    caps = page["caps"]

    # distribute images: one image per slot between paragraphs, spaced around middle
    n_img = len(images)
    n_par = len(paras)
    blocks = []
    if n_par == 0:
        for img in images:
            blocks.append(f"![{caption_for(img, caps)}]({img})")
        body = "\n\n".join(blocks)
    else:
        # choose insertion points (between paragraph i and i+1): indices 0..n_par-1
        if n_img == 0:
            slots = []
        else:
            # spread slots across the middle region of the paragraph sequence
            start = max(0, n_par // 2 - n_img // 2)
            slots = [min(start + k, n_par - 1) for k in range(n_img)]
            # ensure strictly increasing insertion slots
            used = -1
            fixed = []
            for s in slots:
                s = max(s, used + 1)
                s = min(s, n_par - 1)
                fixed.append(s)
                used = s
            slots = fixed
        img_at = {}
        for img, slot in zip(images, slots):
            img_at.setdefault(slot, []).append(img)
        for i, p in enumerate(paras):
            blocks.append(p)
            for img in img_at.get(i, []):
                blocks.append(f"![{caption_for(img, caps)}]({img})")
        body = "\n\n".join(blocks)

    header = "\n".join(out).rstrip("\n")
    return header + "\n\n" + body + "\n"


def main():
    entries = sorted(glob.glob(os.path.join(CONTENT, "*", "index.md")))
    targets = entries
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    preview = "--preview" in sys.argv
    preview_dir = os.path.join(BASE, "tools", "preview")
    if args:
        targets = [e for e in entries if any(p in e for p in args)]
    results = [build_page(os.path.dirname(e)) for e in targets]
    results.sort(key=lambda p: (p["date"], p["name"]))

    for page in results:
        year = page["date"][:4] or "unknown"
        slug_clean = re.sub(r'^\d{4}-\d{2}-\d{2}\.', '', page["name"])
        fname = f"{page['date']}.{slug_clean}.md" if page["date"] else f"{slug_clean}.md"
        outdir = preview_dir if preview else os.path.join(BASE, "static", year)
        os.makedirs(outdir, exist_ok=True)
        for img in page["images"]:
            shutil.copy2(os.path.join(page["entry_dir"], img), os.path.join(outdir, img))
        with open(os.path.join(outdir, fname), "w", encoding="utf-8") as f:
            f.write(render(page))
        print(f"WROTE {outdir}/{fname}  (images: {len(page['images'])})")


if __name__ == "__main__":
    main()
