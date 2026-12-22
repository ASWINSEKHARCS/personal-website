# How to update your website

Everything on the site comes from one file: **`content.yml`**.
You never need to touch the HTML, CSS or JavaScript.

---

## Easiest: the dashboard (forms, photo uploads, any device)

Open **https://aswinsekharcs.github.io/personal-website/admin/** and sign in.

**One-time setup: create your sign-in token**
1. Go to https://github.com/settings/personal-access-tokens/new (fine-grained token).
2. Name: `Website dashboard`. Expiration: up to 1 year.
3. Repository access: **Only select repositories** → `personal-website`.
4. Permissions → Repository permissions → **Contents: Read and write**.
5. Click **Generate token** and copy it. Keep it private, like a password.

**Signing in:** on the dashboard click **Sign In Using Access Token** and paste the token.
The browser remembers it until you sign out (avatar menu → Sign Out).

**Editing:** open *Website → Website content*, expand a section, change text,
add/remove/reorder items, upload photos or a new CV, then click **Save**.
Each save is a commit to GitHub; the live site updates in about 1 minute.

Notes
- Saving rewrites `content.yml` neatly, so the `#` help comments inside it are removed.
  That is expected; this guide keeps the explanations.
- Publications still refresh from Google Scholar; add missing ones under
  *Publications → Manual entries*.
- On your own computer you can also open http://localhost:8000/admin/ in Chrome/Edge and
  choose **Work with Local Repository** (select this folder). That edits the local files
  only, which is handy for previewing before anything goes live.
- Anyone can see the dashboard's sign-in page, but only someone with your token can change
  the site. If a token leaks, delete it at https://github.com/settings/tokens.

## Option A: Edit on GitHub (any device, nothing to install)

1. Open https://github.com/ASWINSEKHARCS/personal-website/blob/main/content.yml
2. Click the ✏️ pencil icon (top-right of the file).
3. Make your change.
4. Click **Commit changes…** → **Commit changes**.
5. The live site updates in about 1 minute:
   https://aswinsekharcs.github.io/personal-website/

A check runs automatically after each save. If you made a formatting mistake,
GitHub emails you and the **Actions** tab shows what went wrong and on which line.

## Option B: Edit in VS Code with live preview

1. Open this folder in VS Code.
2. Start the preview server: **Terminal → Run Task… → Preview website**
   (or run `python -m http.server 8000` in a terminal).
3. Open the preview inside VS Code: press `Ctrl+Shift+P`, type
   **Simple Browser: Show**, and enter `http://localhost:8000`.
   Drag that tab beside `content.yml`.
4. Edit `content.yml` and save (`Ctrl+S`). The preview refreshes itself within
   a second.
5. When you're happy, publish from the Source Control panel: write a short
   message, **Commit**, then **Sync / Push**.

---

## Common edits

### Add a publication
Usually nothing to do: publications are pulled from Google Scholar every Monday.
To refresh immediately: GitHub → **Actions** → *Update publications from Google
Scholar* → **Run workflow**.

For something not on Scholar yet, add it under `publications: manual:` in
`content.yml`:

```yaml
  manual:
    - title: My new paper
      authors: Aswin Sekhar C S, A Coauthor
      venue: Journal of Neural Engineering
      year: 2026
      type: Journal Article        # Journal Article | Conference Paper | Patent | Preprint
      link: https://doi.org/10.xxxx/xxxxx
```

### Add a project
Copy an existing project block under `projects:` (from its `- id:` line to just
before the next `- id:`), paste it, and change the text. Give it a new, unique `id`
without spaces. Put its image in `assets/img/` and set `image:` to that path.
Set `featured: true` to show it first.

Each project gets its own shareable link: `.../#project/<id>`

### Add an award, talk or role
Copy an existing item in `awards:`, `talks:` or `leadership:` and edit it.
Items appear in the order you list them, so put the newest first.

### Change your photo
Replace `assets/img/profile.jpg` with a new image that has the same name. A
portrait-shaped photo works best.

### Add your CV, LinkedIn, GitHub or ORCID
Fill in the matching line under `profile: links:`. For a CV, upload the PDF to
`assets/` (e.g. `assets/Aswin_CV.pdf`) and set `cv: assets/Aswin_CV.pdf`.
Buttons and icons appear automatically. An empty `""` keeps them hidden.

### Hide or reorder sections
At the bottom of `content.yml`, under `site: sections:`, set a section to
`false` to hide it, or move its line up or down to change the order.

### Text formatting
Inside most text you can use `**bold**`, `*italic*` and `[link text](https://...)`.

---

## YAML in 60 seconds (avoiding mistakes)

- Indent with **spaces**, never tabs. Items in the same list line up exactly.
- List items start with `- ` (a dash **and** a space).
- If text contains `: ` (colon + space) or starts with a quote, wrap it in quotes:
  `note: 'Poster: "Computing and Controlling the Brain Waves"'`
- In square-bracket lists `[a, b, c]`, commas separate items. If one item
  contains a comma, quote it: `[Python, "Artifact removal (ICA, TARA)"]`
- `>-` before a paragraph lets you write long text across several lines.

If the site ever shows *"The site content could not be read"*, it tells you the
line number with the mistake. Fix that line and save again.
To check before publishing: `python scripts/check_content.py`
