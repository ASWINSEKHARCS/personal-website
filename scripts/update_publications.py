"""Refresh publications.json from Google Scholar.

Run locally:   pip install scholarly pyyaml  &&  python scripts/update_publications.py
On GitHub:     runs automatically every week (see .github/workflows/update-publications.yml)

The Scholar author ID is read from content.yml (publications.scholar_url),
so you never need to edit this file.
"""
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


def main():
    try:
        pubs = fetch(scholar_id())
    except Exception as e:  # noqa: BLE001
        print(f"ERROR: {e}\nKeeping the existing publications.json unchanged.")
        sys.exit(1)
    if not pubs:
        print("Scholar returned nothing — keeping the existing publications.json unchanged.")
        sys.exit(1)
    OUT.write_text(json.dumps(pubs, indent=4, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"\nSaved {len(pubs)} publications to {OUT.name}.")


if __name__ == "__main__":
    main()
