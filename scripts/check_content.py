"""Checks content.yml for common mistakes. Run: python scripts/check_content.py"""
import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
errors, warnings = [], []

text = (ROOT / "content.yml").read_text(encoding="utf-8")
if "\t" in text:
    line = text[: text.index("\t")].count("\n") + 1
    errors.append(f"content.yml line {line}: contains a TAB character — use spaces for indentation.")

try:
    data = yaml.safe_load(text) or {}
except yaml.YAMLError as e:
    print(f"content.yml is not valid YAML:\n{e}")
    sys.exit(1)

if not (data.get("profile") or {}).get("name"):
    errors.append("profile.name is missing.")

ids = set()
for i, p in enumerate(data.get("projects") or [], 1):
    where = f"projects item {i} ({p.get('title', '?')})"
    if not p.get("id"):
        errors.append(f"{where}: missing id.")
    elif p["id"] in ids:
        errors.append(f"{where}: id '{p['id']}' is used twice.")
    elif " " in str(p["id"]):
        errors.append(f"{where}: id must not contain spaces.")
    ids.add(p.get("id"))
    if not p.get("title"):
        errors.append(f"{where}: missing title.")
    img = p.get("image")
    if img and not (ROOT / img).exists():
        errors.append(f"{where}: image file '{img}' not found.")

photo = (data.get("profile") or {}).get("photo")
if photo and not (ROOT / photo).exists():
    errors.append(f"profile.photo '{photo}' not found.")

cv = ((data.get("profile") or {}).get("links") or {}).get("cv")
if cv and not cv.startswith("http") and not (ROOT / cv).exists():
    errors.append(f"profile.links.cv '{cv}' not found.")

try:
    json.loads((ROOT / "publications.json").read_text(encoding="utf-8"))
except Exception as e:  # noqa: BLE001
    errors.append(f"publications.json is not valid JSON: {e}")

for w in warnings:
    print("warning:", w)
if errors:
    print("Problems found:")
    for e in errors:
        print("  -", e)
    sys.exit(1)
print("content.yml looks good ✓")
