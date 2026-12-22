# Aswin Sekhar C S — Research Website

Personal academic website: brain–computer interfaces, EEG signal processing and machine learning.

**Live:** https://aswinsekharcs.github.io/personal-website/

## Updating content

All content lives in **[`content.yml`](content.yml)**. See **[EDITING.md](EDITING.md)** for a step-by-step guide.
Publications refresh automatically from Google Scholar every week.

## How it works

A static site with no build step, hosted on GitHub Pages.

```
├── content.yml                 # ← all site content (edit this)
├── publications.json           # auto-generated from Google Scholar
├── index.html                  # page shell
├── project-details.html        # redirects old project links to the new page
├── assets/
│   ├── css/site.css            # design: colours, type, layout (light + dark)
│   ├── js/app.js               # renders content.yml into the page
│   ├── js/hero.js              # interactive EEG-trace hero animation
│   ├── img/                    # photo + project images
│   └── vendor/js-yaml.min.js   # YAML parser
├── scripts/
│   ├── update_publications.py  # Google Scholar → publications.json
│   └── check_content.py        # validates content.yml
└── .github/workflows/
    ├── update-publications.yml # weekly Scholar refresh (+ manual "Run workflow")
    └── check-content.yml       # validates content.yml on every push
```

## Local preview

```bash
python -m http.server 8000
```

Open http://localhost:8000. When previewing locally the page reloads itself on every save.

© Aswin Sekhar C S. All rights reserved.
