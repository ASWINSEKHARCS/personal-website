"""Refresh publications.json from Google Scholar.

Run locally:   pip install scholarly pyyaml  &&  python scripts/update_publications.py
On GitHub:     runs automatically every week (see .github/workflows/update-publications.yml)

The Scholar author ID is read from content.yml (publications.scholar_url),
so you never need to edit this file.
"""
import difflib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "publications.json"


def scholar_id():
    try:
        import yaml
        data = yaml.safe_load((ROOT / "content.yml").read_text(encoding="utf-8"))
        url = (data.get("publications") or {}).get("scholar_url", "")
        m = re.search(r"user=([\w-]+)", url)
        if m:
            return m.group(1)
    except Exception as e:  # noqa: BLE001
        print(f"Could not read Scholar ID from content.yml ({e}); using default.")
    return "4EihBncAAAAJ"


def classify(venue: str) -> str:
    v = venue or ""
    if re.search(r"patent", v, re.I):
        return "Patent"
    if re.search(r"arxiv|biorxiv|medrxiv|preprint", v, re.I):
        return "Preprint"
    if re.search(r"conference|proceedings|symposium|workshop|congress|annual|indiscon|\bconf\b", v, re.I):
        return "Conference Paper"
    if re.search(r"journal|transactions|letters|\d+\s*\(\d+\)", v, re.I):
        return "Journal Article"
    return "Article"


def fetch(author_id):
    from scholarly import scholarly

    print(f"Fetching publications for Scholar ID {author_id} ...")
    author = scholarly.fill(scholarly.search_author_id(author_id), sections=["publications"])
    pubs = []
    for pub in author.get("publications", []):
        try:
            pub = scholarly.fill(pub)
        except Exception as e:  # noqa: BLE001
            print(f"  warning: could not fill details: {e}")
        bib = pub.get("bib", {})
        venue = bib.get("citation") or bib.get("journal") or bib.get("venue") or ""
        entry = {
            "title": bib.get("title", "Untitled"),
            "authors": bib.get("author", ""),
            "venue": venue,
            "year": int(bib["pub_year"]) if str(bib.get("pub_year", "")).isdigit() else "",
            "type": classify(venue),
            "link": f"https://scholar.google.com/citations?view_op=view_citation&hl=en&user={author_id}"
                    f"&citation_for_view={pub.get('author_pub_id', '')}",
        }
        pubs.append(entry)
        print(f"  + {entry['title']} ({entry['year']})")
    pubs.sort(key=lambda p: p["year"] or 0, reverse=True)
    return pubs


UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")


def _get(url):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def _text(fragment):
    import html
    return html.unescape(re.sub(r"<.*?>", "", fragment)).replace("\xa0", " ").strip()


def _key(title):
    return re.sub(r"[^a-z0-9]", "", str(title).lower())[:60]


def fetch_profile_page(author_id):
    """Fallback when the scholarly library is blocked: read the public profile page,
    then each paper's detail page for the full author list and venue."""
    import html
    import time

    print(f"Reading the public Scholar profile {author_id} ...")
    base = "https://scholar.google.com"
    page = _get(f"{base}/citations?user={author_id}&hl=en&cstart=0&pagesize=100")
    if "gsc_a_tr" not in page:
        raise RuntimeError("profile page had no publications (Scholar may be showing a captcha)")
    known = {}
    if OUT.exists():
        try:
            known = {_key(p["title"]): p for p in json.loads(OUT.read_text(encoding="utf-8")) if p.get("authors")}
        except Exception:  # noqa: BLE001
            pass
    pubs, seen = [], set()
    for row in re.findall(r'<tr class="gsc_a_tr">(.*?)</tr>', page, re.S):
        a = re.search(r'href="(/citations\?view_op=view_citation[^"]*)"[^>]*class="gsc_a_at"[^>]*>(.*?)</a>', row, re.S) \
            or re.search(r'class="gsc_a_at"[^>]*href="([^"]*)"[^>]*>(.*?)</a>', row, re.S)
        if not a:
            continue
        href, title = html.unescape(a.group(1)), _text(a.group(2))
        year = re.search(r'gsc_a_h gsc_a_hc gs_ibl">(\d{4})<', row)
        if not year:
            continue  # Scholar's undated duplicates of a paper that is already listed
        key = _key(title)
        if key in seen:
            continue
        seen.add(key)
        y = int(year.group(1))
        link = base + href.replace("&pagesize=100", "")
        match = known.get(key) or next((v for k, v in known.items()
                                         if difflib.SequenceMatcher(None, k, key).ratio() > .9), None)
        if match:  # already have full details: keep them (title follows Scholar)
            entry = dict(match, title=title, year=match.get("year") or y, link=link)
            pubs.append(entry)
            print(f"  = {entry['title']} ({entry['year']})")
            continue
        gray = [_text(g) for g in re.findall(r'<div class="gs_gray">(.*?)</div>', row, re.S)]
        authors, venue = (gray + ["", ""])[:2]
        fields = {}
        try:
            time.sleep(2)
            detail = _get(base + href)
            fields = {_text(k).lower(): _text(v) for k, v in re.findall(
                r'<div class="gsc_oci_field">(.*?)</div>\s*<div class="gsc_oci_value">(.*?)</div>', detail, re.S)}
        except Exception as e:  # noqa: BLE001
            print(f"  (detail page unavailable: {e})")
        if fields.get("authors") or fields.get("inventors"):
            authors = fields.get("authors") or fields.get("inventors")
        if "patent number" in fields or "patent office" in fields:
            venue = f"{fields.get('patent office', '')} Patent {fields.get('patent number', '')}, {y}".strip()
        elif any(k in fields for k in ("journal", "conference", "book", "source")):
            venue = (fields.get("journal") or fields.get("conference") or fields.get("book") or fields.get("source"))
            vol, iss, pages = fields.get("volume"), fields.get("issue"), fields.get("pages")
            if vol:
                venue += f" {vol}" + (f" ({iss})" if iss else "")
            if pages:
                venue += f", {pages}"
            venue += f", {y}"
        # the profile list cuts long venues short: "... (SMC …, 2025" -> "... (SMC), 2025"
        venue = re.sub(r"\(([^()]*?)\s*…", r"(\1)", venue).replace(" …", "").strip()
        entry = {
            "title": title,
            "authors": " and ".join(a.strip() for a in authors.split(",") if a.strip() and a.strip() != "..."),
            "venue": venue,
            "year": y,
            "type": "Patent" if "patent" in venue.lower() else classify(venue),
            "link": link,
        }
        pubs.append(entry)
        print(f"  + {entry['title']} ({entry['year']})")
    pubs.sort(key=lambda p: p["year"] or 0, reverse=True)
    return pubs


def main():
    author_id = scholar_id()
    # The public profile page is the most reliable source; the scholarly library is a backup.
    try:
        pubs = fetch_profile_page(author_id)
    except Exception as e:  # noqa: BLE001
        print(f"Profile page failed ({e}); trying the scholarly library ...")
        try:
            pubs = fetch(author_id)
        except Exception as e2:  # noqa: BLE001
            print(f"ERROR: {e2}\nKeeping the existing publications.json unchanged.")
            sys.exit(1)
    if not pubs:
        print("Scholar returned nothing — keeping the existing publications.json unchanged.")
        sys.exit(1)
    OUT.write_text(json.dumps(pubs, indent=4, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nSaved {len(pubs)} publications to {OUT.name}.")


if __name__ == "__main__":
    main()
