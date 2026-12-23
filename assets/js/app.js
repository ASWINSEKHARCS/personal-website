// Builds the whole site from content.yml (+ publications.json).
// You should not need to edit this file to change content — edit content.yml.

import { startBackdrop } from './hero.js';

const SECTIONS = {
    about: { label: 'About', render: renderAbout },
    research: { label: 'Research', render: renderResearch },
    publications: { label: 'Publications', render: renderPublications },
    software: { label: 'Software', render: renderSoftware },
    awards: { label: 'Awards', render: renderAwards },
    talks: { label: 'Talks & Service', nav: 'Talks', render: renderTalks },
    education: { label: 'Education', render: renderEducation },
    skills: { label: 'Skills', render: renderSkills, hideInNav: true },
    testimonials: { label: 'Testimonials', render: renderTestimonials },
    contact: { label: 'Contact', render: renderContact },
};

const state = { data: null, pubs: [], projects: [] };

/* ================================================================ */
/*  boot                                                            */
/* ================================================================ */
boot();

async function boot() {
    const main = document.getElementById('main');
    let data, updated;
    try {
        const res = await fetch('content.yml', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`Could not load content.yml (HTTP ${res.status})`);
        updated = res.headers.get('last-modified');
        data = jsyaml.load(await res.text()) || {};
    } catch (err) {
        main.innerHTML = errorBox(err);
        return;
    }
    state.data = data;

    let pubs = [];
    try {
        const r = await fetch('publications.json', { cache: 'no-cache' });
        if (r.ok) pubs = await r.json();
    } catch (e) { console.warn('publications.json not loaded', e); }
    state.pubs = preparePublications(pubs, data.publications || {});
    state.projects = sortProjects(data.projects || []);

    const p = data.profile || {};
    document.title = `${p.name || ''} — ${p.role || ''}`.replace(/ — $/, '');
    document.getElementById('brand-name').textContent = p.name || '';
    applyDefaultTheme(data.site?.default_theme);

    const enabled = sectionOrder(data);
    let html = renderHero(data);
    // a text-free "scene break" before each key section lets the BCI animation show in full
    // (the first four sections, so all four animation stages stay reachable)
    const SCENES = enabled.slice(0, 4);
    enabled.forEach((key, i) => {
        if (SCENES.includes(key)) html += `<div class="scene-break" data-scene="${key}" aria-hidden="true"></div>`;
        html += SECTIONS[key].render(data, i + 1, i % 2 === 1);
    });
    main.innerHTML = html;

    buildNav(enabled);
    document.getElementById('footer-text').innerHTML =
        `© ${new Date().getFullYear()} ${esc(p.name || '')}` +
        (updated ? ` · Updated ${new Date(updated).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}` : '');

    const canvas = document.getElementById('bci-canvas');
    if (canvas) startBackdrop({
        canvas,
        hero: document.getElementById('top'),
        anchors: [...document.querySelectorAll('.scene-break')],
    });
    wireUp();
    rotateFocus();
    testimonialsCarousel();
    devLiveReload();
}

function sectionOrder(data) {
    const s = data.site?.sections;
    if (!s) return Object.keys(SECTIONS);
    return Object.keys(s).filter(k => s[k] && SECTIONS[k]);
}

function errorBox(err) {
    const line = err.mark ? `\n\nLine ${err.mark.line + 1}, column ${err.mark.column + 1}` : '';
    return `<div class="container"><div class="error-box">
        <h2>The site content could not be read</h2>
        <p>There is probably a small formatting mistake in <code>content.yml</code> — often a tab instead of spaces,
        a missing space after a dash, or a colon inside text that needs "quotes". See EDITING.md for help.</p>
        <pre>${esc(err.message || String(err))}${line}</pre></div></div>`;
}

/* ================================================================ */
/*  helpers                                                         */
/* ================================================================ */
function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Tiny markdown: **bold**, *italic*, [text](url)
function md(s) {
    return esc(s)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
            const url = u.replace(/&amp;/g, '&');
            if (!/^(https?:|mailto:|\/|#|[\w.-]+\/)/i.test(url)) return t;
            const ext = /^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : '';
            return `<a class="inline-link" href="${esc(url)}"${ext}>${t}</a>`;
        });
}

function safeUrl(u) {
    if (!u) return '';
    const s = String(u).trim();
    return /^(javascript|data|vbscript):/i.test(s) ? '' : s;
}

function extAttrs(u) {
    return /^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : '';
}

function list(x) { return Array.isArray(x) ? x : []; }

function head(n, kicker, title, sub = '', extra = '') {
    return `<div class="section-head reveal">
        <div>
            ${kicker ? `<div class="section-kicker">${String(n).padStart(2, '0')} / ${esc(kicker)}</div>` : ''}
            <h2>${esc(title)}</h2>
        </div>
        ${sub ? `<p class="section-sub">${md(sub)}</p>` : ''}${extra}
    </div>`;
}

function section(id, alt, inner) {
    return `<section class="section${alt ? ' alt' : ''}" id="${id}"><div class="container">${inner}</div></section>`;
}

const I = {
    mail: '<svg viewBox="0 0 24 24"><path d="M2 5.5A2.5 2.5 0 0 1 4.5 3h15A2.5 2.5 0 0 1 22 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 18.5v-13zm2.3.2L12 11.6l7.7-5.9H4.3zM20 7.8l-7.4 5.7a1 1 0 0 1-1.2 0L4 7.8v10.7c0 .3.2.5.5.5h15c.3 0 .5-.2.5-.5V7.8z"/></svg>',
    scholar: '<svg viewBox="0 0 24 24"><path d="M5.242 13.769L0 9.5 12 0l12 9.5-5.242 4.269C17.548 11.249 14.978 9.5 12 9.5c-2.977 0-5.548 1.748-6.758 4.269zM12 10a7 7 0 1 0 0 14 7 7 0 0 0 0-14z"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.125 2.062 2.062 0 0 1 0 4.125zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>',
    github: '<svg viewBox="0 0 24 24"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61-.546-1.385-1.335-1.755-1.335-1.755-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>',
    orcid: '<svg viewBox="0 0 24 24"><path d="M12 0a12 12 0 1 0 0 24 12 12 0 0 0 0-24zM7.4 5.6a1 1 0 1 1 0 2 1 1 0 0 1 0-2zM6.6 9h1.6v9H6.6V9zm3.6 0h4.2c3 0 4.4 2.2 4.4 4.5 0 2.5-1.9 4.5-4.4 4.5h-4.2V9zm1.6 1.5v6h2.5c2.3 0 2.9-1.7 2.9-3 0-1.9-1.2-3-2.9-3h-2.5z"/></svg>',
    researchgate: '<svg viewBox="0 0 24 24"><path d="M3 2h18a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm4.6 5.2v9.6h1.8v-3.9h1.1l2.2 3.9h2l-2.4-4.2c1.2-.4 1.9-1.3 1.9-2.7 0-1.8-1.2-2.7-3.2-2.7H7.6zm1.8 1.5h1.4c.9 0 1.4.4 1.4 1.2s-.5 1.3-1.4 1.3H9.4V8.7zm8.3-1.6c-1.5 0-2.4 1-2.4 2.6v.9c0 1.6.9 2.6 2.4 2.6 1.4 0 2.3-.9 2.3-2.3v-1.2h-2.3v1h1.1v.3c0 .6-.4 1-1.1 1-.7 0-1.1-.5-1.1-1.4v-.9c0-.9.4-1.4 1.1-1.4.5 0 .9.3 1 .8h1.2c-.1-1.2-1-2-2.2-2z"/></svg>',
    cv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    code: '<svg viewBox="0 0 24 24"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>',
    wave: '<svg viewBox="0 0 24 24"><path d="M2 12h4l2-6 4 12 3-9 2 3h5"/></svg>',
    trophy: '<svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>',
    cap: '<svg viewBox="0 0 24 24"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5M22 9v6"/></svg>',
    medal: '<svg viewBox="0 0 24 24"><circle cx="12" cy="15" r="6"/><path d="M8.5 10 5 3h4l3 5M15.5 10 19 3h-4l-1.5 2.5"/></svg>',
};

/* ================================================================ */
/*  hero                                                            */
/* ================================================================ */
function renderHero(d) {
    const p = d.profile || {};
    const focus = list(p.hero_focus);
    const cv = safeUrl((p.links || {}).cv);

    const intro = `
      <div class="hero-id">
        <div class="hero-text">
          <p class="hero-hi">Hi, I’m</p>
          <h1>${esc(p.name).replace(/ (?=\S{1,2}(\s|$))/g, '\u00a0')}</h1>
          <p class="hero-role">${esc(p.role)}</p>
          ${focus.length ? `<div class="hero-focus">
            <div class="hf-label">Currently exploring</div>
            <ul class="hf-roll">${focus.map((f, i) => `<li${i === 0 ? ' class="on"' : ''}>${esc(f)}</li>`).join('')}</ul>
          </div>` : ''}
          <div class="hero-actions">
            ${cv
                ? `<a class="btn btn-primary" href="${esc(encodeURI(cv))}" download="${esc(cv.split('/').pop())}">CV ${I.down}</a>`
                : d.site?.sections?.research === false
                ? `<a class="btn btn-primary" href="#about">About me ${I.arrow}</a>`
                : `<a class="btn btn-primary" href="#research">View research ${I.arrow}</a>`}
            <a class="btn" href="#publications">Publications</a>
          </div>
        </div>
      </div>`;

    return `<section class="hero" id="top">
      <div class="container hero-grid">
        ${intro}
        <div class="hero-visual" aria-hidden="true"></div>
      </div>
      <a class="hero-cue" href="#about" aria-label="Scroll to about"><span class="mouse"></span></a>
    </section>`;
}

// Hero research focus: one area at a time, rolling up to the next.
function rotateFocus() {
    const items = [...document.querySelectorAll('.hf-roll li')];
    if (items.length < 2) return;
    let i = 0;
    setInterval(() => {
        if (document.hidden) return;
        const cur = items[i];
        cur.classList.replace('on', 'out');
        setTimeout(() => cur.classList.remove('out'), 700);
        i = (i + 1) % items.length;
        items[i].classList.add('on');
    }, 2800);
}

// Research experience grouped by institution (the part of "place" before the comma),
// newest first, with each group's logos, name and overall years.
function renderExperience(exp) {
    return `<div class="xp reveal">
        <div class="xp-head">
          <h3 class="xp-title">Research Experience</h3>
        </div>
        <ol class="xp-line">${exp.map(e => {
            const cur = /present/i.test(e.period || '');
            const logos = [].concat(e.logo || []).filter(Boolean);
            const parts = String(e.place || '').split(/\s*,\s*/);
            const where = parts.length > 1 ? [parts.pop()] : [];
            const inst = parts.join(', ');
            return `
          <li class="xp-item${cur ? ' now' : ''}">
            <span class="xp-period">${esc(e.period)}</span>
            <span class="xp-dot"></span>
            <div class="xp-main">
              <h4>${esc(e.lab)}${cur ? '<span class="xp-current">Current</span>' : ''}</h4>
              <p class="xp-meta"><strong>${esc(inst)}</strong>${where.length ? `<span class="xp-sep">${esc(where.join(', '))}</span>` : ''}</p>
            </div>
            <p class="xp-pi">${e.pi ? `<span class="xp-pi-label">Principal Investigator</span><span class="xp-pi-name">${esc(e.pi)}</span>` : ''}</p>
            ${logos.length ? `<div class="xp-logos">${logos.map(l => `<img src="${esc(l)}" alt="" loading="lazy">`).join('')}</div>` : ''}
          </li>`;
        }).join('')}</ol>
      </div>`;
}

function autoStat(kind, d) {
    switch (kind) {
        case 'publications': return state.pubs.filter(p => p.type !== 'Patent').length;
        case 'patents': return state.pubs.filter(p => p.type === 'Patent').length;
        case 'projects': return list(d.projects).length;
        case 'awards': return list(d.awards).length;
        case 'software': return list(d.software).length;
        case 'open_source': return list(d.open_source).length;
        case 'talks': return list(d.talks).length;
        default: return '';
    }
}

/* ================================================================ */
/*  about                                                           */
/* ================================================================ */
function renderAbout(d, n, alt) {
    const p = d.profile || {};
    const L = p.links || {};
    const statColors = ['#0e7490', '#0f766e', '#6d28d9', '#b45309', '#be185d'];
    const stats = list(d.stats).map((s, i) => {
        const v = s.auto ? autoStat(s.auto, d) : s.value;
        return `<div class="stat" style="--sc:${statColors[i % statColors.length]}"><div class="stat-value" data-count="${esc(v)}">${esc(v)}</div><div class="stat-label">${esc(s.label)}</div></div>`;
    }).join('');
    // current appointments: names split on "&" show one per line
    const positions = list(d.positions).map(x => {
        const org = String(x.org || '');
        const people = list(x.people).map(pp => {
            const names = String(pp.name || '').split(/\s*&\s*/).filter(Boolean);
            const shown = names.map((nm, k) => k === 0 && pp.url
                ? `<a href="${esc(safeUrl(pp.url))}" target="_blank" rel="noopener">${esc(nm)}</a>` : `<span>${esc(nm)}</span>`).join('');
            return `<div class="appt-person"><dt>${esc(pp.label)}</dt><dd>${shown}</dd></div>`;
        }).join('');
        return `
      <article class="card appt">
        <header class="appt-head">
          <span class="appt-when"><span class="appt-live"></span>${esc(x.period)}</span>
        </header>
        <h4 class="appt-role">${esc(x.title)}</h4>
        <p class="appt-org">${esc(org.replace(/\s*\([^)]*\)\s*/g, ' ').trim())}</p>
        ${x.detail ? (() => {
            // "Dept, Service, Cluster" → department on its own line, the rest as a quieter line
            const [main, ...rest] = String(x.detail).split(/\s*,\s*/);
            return `<p class="appt-detail">${md(main)}</p>${rest.length ? `<p class="appt-sub">${rest.map(esc).join('<span>·</span>')}</p>` : ''}`;
        })() : ''}
        ${people ? `<dl class="appt-people">${people}</dl>` : ''}
      </article>`;
    }).join('');
    const links = [
        ['mail', L.email && `mailto:${L.email}`, 'Email'],
        ['scholar', L.scholar, 'Google Scholar'],
        ['linkedin', L.linkedin, 'LinkedIn'],
        ['github', L.github, 'GitHub'],
        ['orcid', L.orcid, 'ORCID'],
        ['researchgate', L.researchgate, 'ResearchGate'],
    ].filter(x => x[1]).map(([k, u, label]) => `<a href="${esc(safeUrl(u))}"${extAttrs(u)} aria-label="${label}" title="${label}">${I[k]}</a>`).join('');

    const exp = list(d.experience);
    return section('about', alt, `
      ${head(n, '', 'About')}
      <div class="about-grid">
        <figure class="profile-card reveal">
          <div class="profile-photo">${p.photo ? `<img src="${esc(p.photo)}" alt="Portrait of ${esc(p.name)}" loading="lazy">` : ''}</div>
          <figcaption>
            <h3>${esc(p.name)}</h3>
            <p class="profile-role">${esc(p.role)}</p>
            ${p.location ? `<p class="profile-loc">${esc(p.location)}</p>` : ''}
            <div class="profile-links">${links}${L.cv ? `<a class="cv-link" href="${esc(encodeURI(safeUrl(L.cv)))}" download="${esc(String(L.cv).split('/').pop())}">${I.cv} CV</a>` : ''}</div>
          </figcaption>
        </figure>
        <div class="about-main">
          <div class="about-intro reveal">
            <p class="bio">${md(p.bio)}</p>
            ${list(p.hero_focus).length ? `<div class="about-focus">
              <span class="af-label">Research focus</span>
              <ul class="focus-line">${list(p.hero_focus).map(t => `<li>${esc(t)}</li>`).join('')}</ul>
            </div>` : `<div class="chips">${list(p.interests).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>`}
          </div>
          ${stats ? `<div class="about-stats reveal">${stats}</div>` : ''}
          ${positions ? `<div class="appts reveal">
            <h3 class="appts-h">Current appointments</h3>
            <div class="appts-grid">${positions}</div>
          </div>` : ''}
        </div>
      </div>
      ${exp.length ? renderExperience(exp) : ''}
    `);
}

/* ================================================================ */
/*  research                                                        */
/* ================================================================ */
function sortProjects(ps) {
    return [...ps].sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0));
}

function renderResearch(d, n, alt) {
    const ps = state.projects;
    const cats = [...new Set(ps.map(p => p.category).filter(Boolean))];
    const filters = cats.length > 1 ? `<div class="filters" role="group" aria-label="Filter projects">
        <button class="filter" data-filter="*" aria-pressed="true">All<span class="count">${ps.length}</span></button>
        ${cats.map(c => `<button class="filter" data-filter="${esc(c)}" aria-pressed="false">${esc(c)}<span class="count">${ps.filter(p => p.category === c).length}</span></button>`).join('')}
    </div>` : '';

    const cards = ps.map((p, i) => `
      <button class="card project reveal" style="--d:${(i % 3) * .06}s" data-cat="${esc(p.category || '')}" data-project="${esc(p.id)}" aria-haspopup="dialog">
        <div class="project-media">
          ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" width="900" height="506">` : ''}
          ${p.category ? `<span class="badge">${esc(p.category)}</span>` : ''}
          ${p.featured ? `<span class="badge featured">Featured</span>` : ''}
        </div>
        <div class="project-body">
          ${p.subtitle ? `<span class="subtitle">${esc(p.subtitle)}</span>` : ''}
          <h3>${esc(p.title)}</h3>
          <p class="summary">${md(p.summary)}</p>
          <div class="project-foot"><span class="mono">${esc(p.period || '')}</span><span class="more">Details <span class="arrow">→</span></span></div>
        </div>
      </button>`).join('');

    return section('research', alt, `
      ${head(n, '', 'Projects', '', filters)}
      <div class="projects" id="projects">${cards}</div>
    `);
}

function openProject(id, push = true) {
    const ps = state.projects;
    const idx = ps.findIndex(p => p.id === id);
    if (idx < 0) return;
    const p = ps[idx];
    const prev = ps[(idx - 1 + ps.length) % ps.length];
    const next = ps[(idx + 1) % ps.length];
    const meta = [['Supervision', p.pi], ['Institution', p.institute], ['Period', p.period]].filter(m => m[1]);

    document.getElementById('modal-body').innerHTML = `
      <button class="icon-btn modal-close" data-close aria-label="Close">${I.close}</button>
      <div class="modal-hero">${p.image ? `<img src="${esc(p.image)}" alt="">` : ''}</div>
      <div class="modal-content">
        ${p.category ? `<span class="tag">${esc(p.category)}</span>` : ''}
        <h2 id="modal-title">${esc(p.title)}</h2>
        ${p.subtitle ? `<p class="subtitle" style="color:var(--accent-ink);font-weight:500">${esc(p.subtitle)}</p>` : ''}
        <dl class="modal-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
        ${p.summary ? `<p style="font-size:17px;color:var(--ink-2);margin-bottom:22px">${md(p.summary)}</p>` : ''}
        ${list(p.highlights).length ? `<ul class="highlights">${list(p.highlights).map(h => `<li>${md(h)}</li>`).join('')}</ul>` : ''}
        ${list(p.tags).length ? `<div class="chips" style="margin-top:26px">${list(p.tags).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        ${ps.length > 1 ? `<div class="modal-nav">
          <button data-goto="${esc(prev.id)}">← Previous<strong>${esc(prev.title)}</strong></button>
          <button data-goto="${esc(next.id)}">Next →<strong>${esc(next.title)}</strong></button>
        </div>` : ''}
      </div>`;
    const dlg = document.getElementById('project-modal');
    if (!dlg.open) dlg.showModal();
    document.getElementById('modal-body').scrollTop = 0;
    if (push) history.replaceState(null, '', `#project/${id}`);
}

/* ================================================================ */
/*  publications                                                    */
/* ================================================================ */
function inferType(p) {
    const v = String(p.venue || '');
    if (/patent/i.test(v)) return 'Patent';
    if (/arxiv|biorxiv|medrxiv|preprint/i.test(v)) return 'Preprint';
    if (/conference|proceedings|symposium|workshop|congress|annual|indiscon|\bconf\b/i.test(v)) return 'Conference Paper';
    if (/journal|transactions|letters|\d+\s*\(\d+\)/i.test(v)) return 'Journal Article';
    return p.type || 'Article';
}

function titleCase(s) {
    const up = (s.match(/[A-Z]/g) || []).length, letters = (s.match(/[a-z]/gi) || []).length;
    if (!letters || up / letters < .6) return s;
    const small = /^(a|an|and|as|at|by|for|from|in|of|on|or|the|to|using|with|via)$/;
    return s.toLowerCase().split(' ').map((w, i) => i && small.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function preparePublications(raw, cfg) {
    const all = [...list(raw), ...list(cfg.manual)];
    const seen = new Set();
    return all.filter(p => {
        const k = String(p.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!k || seen.has(k)) return false;
        seen.add(k); return true;
    }).map(p => ({
        ...p,
        title: titleCase(String(p.title).trim()),
        authors: String(p.authors || '').split(/\s+and\s+|\s*,\s*/).filter(Boolean).join(', '),
        type: p.type_override || (p.type && p.type !== 'Conference Paper' ? p.type : inferType(p)),
        year: p.year && p.year !== 'N/A' ? Number(p.year) || p.year : '',
    })).sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
}

function highlightAuthors(authors) {
    const names = list(state.data.publications?.highlight_names).filter(Boolean)
        .sort((a, b) => b.length - a.length)
        .map(n => esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
    const e = esc(authors);
    return names.length ? e.replace(new RegExp(`(${names.join('|')})`, 'gi'), '<strong>$1</strong>') : e;
}

function renderPublications(d, n, alt) {
    const cfg = d.publications || {};
    const types = [...new Set(state.pubs.map(p => p.type))];
    const order = ['Journal Article', 'Conference Paper', 'Patent', 'Preprint'];
    types.sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9));
    const plural = t => ({ 'Journal Article': 'Journals', 'Conference Paper': 'Conferences', 'Patent': 'Patents', 'Preprint': 'Preprints' }[t] || t);

    return section('publications', alt, `
      ${head(n, '', 'Research Publications')}
      <div class="pub-toolbar reveal">
        <label class="search">
          ${I.search}
          <input type="search" id="pub-search" placeholder="Search titles, co-authors, venues…" aria-label="Search publications" autocomplete="off">
          <kbd>/</kbd>
        </label>
        ${types.length > 1 ? `<div class="seg" role="group" aria-label="Filter by type">
          <button data-type="*" aria-pressed="true">All</button>
          ${types.map(t => `<button data-type="${esc(t)}" aria-pressed="false">${esc(plural(t))}</button>`).join('')}
        </div>` : ''}
      </div>
      <div id="pub-list"></div>
      <div class="pub-more reveal">
        <div id="pub-toggle"></div>
        ${cfg.scholar_url ? `<a class="btn pub-scholar" href="${esc(safeUrl(cfg.scholar_url))}" target="_blank" rel="noopener">${I.scholar.replace('<svg', '<svg style="fill:currentColor;stroke:none"')} Full profile on Google Scholar ${I.ext}</a>` : ''}
      </div>
    `);
}

function drawPublications() {
    const box = document.getElementById('pub-list');
    if (!box) return;
    const q = (document.getElementById('pub-search')?.value || '').trim().toLowerCase();
    const type = document.querySelector('.seg [aria-pressed="true"]')?.dataset.type || '*';
    const items = state.pubs.filter(p =>
        (type === '*' || p.type === type) &&
        (!q || `${p.title} ${p.authors} ${p.venue} ${p.year}`.toLowerCase().includes(q)));

    if (!items.length) {
        const sl = document.getElementById('pub-toggle'); if (sl) sl.innerHTML = '';
        box.innerHTML = `<div class="empty">${state.pubs.length ? 'No publications match your search.' : 'Publications will appear here once publications.json is available.'}</div>`;
        return;
    }
    // show the latest few; the rest open with "Show more" (searching or filtering shows every match)
    const LIMIT = 4;
    const browsing = !q && type === '*';
    const hidden = browsing && !state.pubsAll ? Math.max(0, items.length - LIMIT) : 0;
    const shown = hidden ? items.slice(0, LIMIT) : items;
    const years = [...new Set(shown.map(p => p.year))];
    box.innerHTML = years.map(y => `
      <div class="pub-year-group">
        <div class="pub-year">${esc(y || '—')}</div>
        <div class="pubs">${shown.filter(p => p.year === y).map(p => {
        return `<article class="card pub">
            <span class="pub-type${p.type === 'Patent' ? ' patent' : ''}">${esc(p.type)}</span>
            <h3 class="pub-title">${p.link ? `<a href="${esc(safeUrl(p.link))}" target="_blank" rel="noopener">${esc(p.title)}</a>` : esc(p.title)}</h3>
            <p class="pub-authors">${highlightAuthors(p.authors)}</p>
            <p class="pub-venue">${esc(p.venue)}</p>
            ${p.link ? `<div class="pub-actions">
              <a class="mini-btn" href="${esc(safeUrl(p.link))}" target="_blank" rel="noopener">${I.ext} Open</a>
            </div>` : ''}
          </article>`;
    }).join('')}</div>
      </div>`).join('');
    const slot = document.getElementById('pub-toggle');
    if (slot) slot.innerHTML = browsing && items.length > LIMIT ? `
        <button class="btn btn-primary pub-toggle" data-pubs-toggle aria-expanded="${state.pubsAll ? 'true' : 'false'}">
          ${state.pubsAll ? 'Show less' : 'Show more'}
          <span class="pub-toggle-arrow" aria-hidden="true">${I.arrow}</span>
        </button>` : '';
}

/* ================================================================ */
/*  software, awards, talks, education, skills, contact             */
/* ================================================================ */
function renderSoftware(d, n, alt) {
    const sw = list(d.software), oss = list(d.open_source);
    if (!sw.length && !oss.length) return '';
    return section('software', alt, `
      ${head(n, '', 'Research Softwares & Open-Source Contributions')}
      ${sw.length ? `<div class="sw-grid">${sw.map((s, i) => `
        <article class="card sw reveal" style="--d:${i * .06}s">
          <div class="sw-icon">${i % 2 ? I.wave : I.code}</div>
          <span class="kind">${esc(s.kind)}</span>
          <h3>${s.link ? `<a href="${esc(safeUrl(s.link))}"${extAttrs(s.link)}>${esc(s.name)}</a>` : esc(s.name)}</h3>
          <p>${md(s.description)}</p>
          <div class="sw-foot"><span>${esc(s.org)}</span>${s.badge ? `<span class="hl">${esc(s.badge)}</span>` : ''}</div>
        </article>`).join('')}</div>` : ''}
      ${oss.length ? `<h3 class="sub-h reveal">Open-source contributions</h3>
      <div class="oss reveal">${oss.map(o => `
        <a href="${esc(safeUrl(o.link))}"${extAttrs(o.link || '')}>
          <span class="yr">${esc(o.year)}</span>
          <div><h4>${esc(o.name)}</h4><p>${md(o.description)}</p></div>
          <span class="plat">${esc(o.platform)} ↗</span>
        </a>`).join('')}</div>` : ''}
    `);
}

function awardIcon(kind = '') {
    const k = kind.toLowerCase();
    if (/compet/.test(k)) return I.trophy;
    if (/schol|fellow/.test(k)) return I.cap;
    if (/research|poster/.test(k)) return I.star;
    return I.medal;
}

function renderAwards(d, n, alt) {
    const a = list(d.awards);
    if (!a.length) return '';
    return section('awards', alt, `
      ${head(n, '', 'Honours & Awards')}
      <div class="awards">${a.map((x, i) => `
        <article class="card award reveal" style="--d:${(i % 3) * .06}s">
          <div class="award-top"><span class="kind">${awardIcon(x.kind)} ${esc(x.kind || 'Award')}</span><span class="period">${esc(x.date)}</span></div>
          <h3>${esc(x.title)}</h3>
          <p class="org">${esc(x.org)}</p>
          ${x.note ? `<p class="note">${md(x.note)}</p>` : ''}
          ${x.metric ? `<span class="metric">${esc(x.metric)}</span>` : ''}
        </article>`).join('')}</div>
    `);
}

function renderTalks(d, n, alt) {
    const t = list(d.talks), l = list(d.leadership), g = list(d.gallery).filter(x => x && x.image);
    if (!t.length && !l.length && !g.length) return '';
    return section('talks', alt, `
      ${head(n, '', 'Teaching, Talks & Leadership')}
      <div class="two-col">
        ${t.length ? `<div class="tl-panel reveal"><h3 class="col-h">Talks & Teaching</h3>${t.map(x => `
          <div class="list-item">
            <h4>${esc(x.title)}</h4><span class="period">${esc(x.date)}</span>
            <p>${esc(x.venue)}</p>
            ${x.kind ? `<span class="tag">${esc(x.kind)}</span>` : ''}
          </div>`).join('')}</div>` : ''}
        ${l.length ? `<div class="tl-panel reveal" style="--d:.08s"><h3 class="col-h">Leadership & Service</h3>${l.map(x => `
          <div class="list-item">
            <h4>${esc(x.role)}</h4><span class="period">${esc(x.period)}</span>
            <p>${esc(x.org)}</p>
          </div>`).join('')}</div>` : ''}
      </div>
      ${g.length ? `<div class="tl-panel gallery reveal">
        <h3 class="col-h">Moments</h3>
        <div class="strip" style="--n:${g.length}">
          <div class="strip-track">${[0, 1].map(copy => g.map((x, i) => `
            <button class="shot-btn" data-shot="${i}"${copy ? ' tabindex="-1" aria-hidden="true"' : ''} aria-label="Enlarge photo">
              <img src="${esc(x.image)}" alt="${copy ? '' : esc(x.caption || 'Photo')}" loading="lazy">
            </button>`).join('')).join('')}
          </div>
        </div>
      </div>
      <dialog class="lightbox" id="lightbox" aria-label="Photo">
        <button class="lightbox-close" data-lightbox-close aria-label="Close">×</button>
        <img alt="">
      </dialog>` : ''}
    `);
}

function renderEducation(d, n, alt) {
    const e = list(d.education);
    if (!e.length) return '';
    return section('education', alt, `
      ${head(n, '', 'Academic Background')}
      <div class="edu-panel reveal">
        <ol class="edu-line" style="--n:${e.length}">${[...e].reverse().map(x => {
            const cur = /present/i.test(x.period || '');
            const [main, ...field] = String(x.degree || '').split(/\s+[—–-]\s+|,\s*/);
            const initials = String(x.school || '').replace(/['’.]/g, '').split(/\s+/)
                .filter(w => /^[A-Z]/.test(w) && !/^(Of|The|And)$/i.test(w)).slice(0, 2).map(w => w[0]).join('');
            return `
          <li class="edu-step${cur ? ' now' : ''}">
            <div class="edu-logo${x.logo ? '' : ' mono'}">${x.logo
                ? `<img src="${esc(x.logo)}" alt="${esc(x.school)} logo" loading="lazy">`
                : `<span>${esc(initials)}</span>`}</div>
            <div class="edu-body">
              <span class="edu-when">${esc(x.period)}${cur ? '<span class="xp-current">Current</span>' : ''}</span>
              <div class="edu-main">
                <h3>${esc(main)}</h3>
                ${field.length ? `<p class="edu-field">${esc(field.join(', '))}</p>` : ''}
                <p class="edu-school">${esc(x.school)}${x.place ? `<span>${esc(x.place)}</span>` : ''}</p>
              </div>
              <div class="edu-extra">${x.detail ? `<p class="edu-detail">${md(x.detail)}</p>` : ''}</div>
            </div>
          </li>`;
        }).join('')}</ol>
      </div>
    `);
}

function skillIcon(group = '') {
    const g = group.toLowerCase();
    const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
    if (/signal|ml|learning/.test(g)) return svg('<path d="M2 12h3l2-6 3 12 3-9 2 6 2-3h5"/>');
    if (/program|system|code/.test(g)) return svg('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>');
    if (/neuro|brain|eeg/.test(g)) return svg('<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>');
    if (/design|simul|cad/.test(g)) return svg('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>');
    if (/profess|lead|soft/.test(g)) return svg('<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.5A5 5 0 0 1 21 19"/>');
    return svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>');
}

function renderSkills(d, n, alt) {
    const s = list(d.skills);
    if (!s.length) return '';
    return section('skills', alt, `
      ${head(n, '', 'Technical Skills & Tools')}
      <div class="skill-grid${s.length % 3 === 2 ? ' last-two-wide' : s.length % 3 === 1 ? ' last-one-wide' : ''}">${s.map((g, i) => `
        <article class="skill-card reveal" style="--d:${i * .05}s">
          <header class="skill-head">
            <span class="skill-ico" aria-hidden="true">${skillIcon(g.group)}</span>
            <h3>${esc(g.group)}</h3>
          </header>
          <ul class="skill-tags">${list(g.items).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        </article>`).join('')}</div>
    `);
}

/* ================================================================ */
/*  testimonials (LinkedIn recommendations)                         */
/* ================================================================ */
function initials(name) {
    return String(name || '').replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '').split(/\s+/).filter(Boolean)
        .slice(0, 2).map(w => w[0].toUpperCase()).join('');
}
function renderTestimonials(d, n, alt) {
    const t = list(d.testimonials).filter(x => x && x.quote && x.name);
    if (!t.length) return '';
    const li = safeUrl(d.profile?.links?.linkedin);
    const recs = li ? li.replace(/\/+$/, '') + '/details/recommendations/' : '';
    const avatar = (x, cls) => x.photo
        ? `<span class="${cls}"><img src="${esc(x.photo)}" alt="" loading="lazy"></span>`
        : `<span class="${cls} mono" style="--h:${[...x.name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360}">${esc(initials(x.name))}</span>`;
    return section('testimonials', alt, `
      ${head(n, '', 'Testimonials', '', recs ? `<a class="btn btn-sm btn-li" href="${esc(recs)}" target="_blank" rel="noopener">${I.linkedin} All recommendations on LinkedIn</a>` : '')}
      <div class="tm reveal" data-tm>
        <div class="tm-stage">
          <span class="tm-mark" aria-hidden="true">“</span>
          ${t.map((x, i) => `
          <figure class="tm-slide${i === 0 ? ' on' : ''}" data-tm-slide="${i}"${i ? ' aria-hidden="true"' : ''}>
            <blockquote class="tm-quote">${String(x.quote).trim().split(/\n\s*\n/).map(p => `<p>${md(p.trim())}</p>`).join("")}</blockquote>
            <button class="tm-more" type="button" data-tm-more hidden>Read more</button>
            <figcaption class="tm-who">
              ${avatar(x, 'tm-av')}
              <span class="tm-meta">
                <strong>${esc(x.name)}</strong>
                ${x.role ? `<small>${esc(x.role)}</small>` : ''}
                ${x.relation || x.date ? `<span class="tm-rel">${esc([x.relation, x.date].filter(Boolean).join(' · '))}</span>` : ''}
              </span>
              ${x.link ? `<a class="tm-in" href="${esc(safeUrl(x.link))}" target="_blank" rel="noopener" aria-label="${esc(x.name)} on LinkedIn">${I.linkedin}</a>` : ''}
            </figcaption>
          </figure>`).join('')}
        </div>
        ${t.length > 1 ? `
        <div class="tm-nav">
          <button class="tm-arrow" type="button" data-tm-step="-1" aria-label="Previous testimonial">${I.arrow}</button>
          <div class="tm-people" role="tablist" aria-label="Choose a testimonial">
            ${t.map((x, i) => `<button type="button" role="tab" class="tm-pick${i === 0 ? ' on' : ''}" data-tm-go="${i}" aria-selected="${i === 0}" aria-label="${esc(x.name)}" title="${esc(x.name)}">${avatar(x, 'tm-av sm')}</button>`).join('')}
          </div>
          <button class="tm-arrow" type="button" data-tm-step="1" aria-label="Next testimonial">${I.arrow}</button>
          <span class="tm-progress" aria-hidden="true"><span></span></span>
        </div>` : ''}
      </div>`);
}

function renderContact(d, n, alt) {
    const c = d.contact || {}, p = d.profile || {}, L = p.links || {};
    const orgs = list(d.positions).map(x => String(x.org || '').replace(/\s*\([^)]*\)\s*$/, '')).filter(Boolean);
    const tile = (href, icon, title, sub, ext = true) => `
          <a class="ct-tile" href="${esc(safeUrl(href))}"${ext ? ' target="_blank" rel="noopener"' : ''}>
            <span class="ct-ico">${icon}</span>
            <span class="ct-txt"><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>
            <span class="ct-go" aria-hidden="true">${ext ? I.ext : I.arrow}</span>
          </a>`;
    return section('contact', alt, `
      <div class="contact-card reveal">
        <div class="ct-intro">
          <h2>${esc(c.heading || 'Connect')}</h2>
          ${c.text ? `<p class="ct-lead">${md(c.text)}</p>` : ''}
          ${list(c.topics).length ? `<ul class="ct-topics">${list(c.topics).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          <dl class="ct-meta">
            ${p.location ? `<div><dt>Based in</dt><dd>${esc(p.location)}</dd></div>` : ''}
            ${orgs.length ? `<div><dt>Affiliations</dt><dd>${orgs.map(esc).join(' &amp;<br>')}</dd></div>` : ''}
          </dl>
        </div>
        <div class="ct-links">
          ${L.email ? `
          <div class="ct-tile ct-email">
            <span class="ct-ico">${I.mail}</span>
            <a class="ct-txt" href="mailto:${esc(L.email)}"><strong>Email</strong><small>${esc(L.email)}</small></a>
            <button class="mini-btn" data-copy="${esc(L.email)}" aria-label="Copy email address">${I.copy} Copy</button>
          </div>` : ''}
          ${L.scholar ? tile(L.scholar, I.scholar, 'Google Scholar', 'Publications & citations') : ''}
          ${L.linkedin ? tile(L.linkedin, I.linkedin, 'LinkedIn', 'Professional profile') : ''}
          ${L.orcid ? tile(L.orcid, I.orcid, 'ORCID', 'Researcher ID') : ''}
          ${L.researchgate ? tile(L.researchgate, I.researchgate, 'ResearchGate', 'Papers & projects') : ''}
          ${L.github ? tile(L.github, I.github, 'GitHub', 'Code & software') : ''}
          ${L.cv ? `
          <a class="ct-tile" href="${esc(encodeURI(safeUrl(L.cv)))}" download="${esc(String(L.cv).split('/').pop())}">
            <span class="ct-ico">${I.cv}</span>
            <span class="ct-txt"><strong>Curriculum vitae</strong><small>Download PDF</small></span>
            <span class="ct-go" aria-hidden="true">${I.down}</span>
          </a>` : ''}
          ${L.email ? `<a class="btn btn-primary ct-send" href="mailto:${esc(L.email)}">${I.send} Send an email</a>` : ''}
        </div>
      </div>
    `);
}

/* ================================================================ */
/*  interactivity                                                   */
/* ================================================================ */
// Spotlight carousel: auto-advances, pauses on hover/focus or while reading, honours reduced motion.
function testimonialsCarousel() {
    const root = document.querySelector('[data-tm]');
    if (!root) return;
    const slides = [...root.querySelectorAll('[data-tm-slide]')];
    const picks = [...root.querySelectorAll('[data-tm-go]')];
    const bar = root.querySelector('.tm-progress span');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const DWELL = 9000;
    let cur = 0, timer = 0, paused = false;
    // long quotes collapse to a few lines with a "Read more" toggle
    slides.forEach(sl => {
        const q = sl.querySelector('.tm-quote'), more = sl.querySelector('[data-tm-more]');
        if (q.scrollHeight > q.clientHeight + 4) { more.hidden = false; q.classList.add('clamped'); }
        more.onclick = () => {
            const open = q.classList.toggle('open');
            more.textContent = open ? 'Show less' : 'Read more';
            paused = open; restart();
        };
    });
    function show(i) {
        cur = (i + slides.length) % slides.length;
        slides.forEach((sl, k) => {
            sl.classList.toggle('on', k === cur);
            sl.setAttribute('aria-hidden', k === cur ? 'false' : 'true');
            if (k !== cur) {
                const q = sl.querySelector('.tm-quote'), more = sl.querySelector('[data-tm-more]');
                q.classList.remove('open'); more.textContent = 'Read more';
            }
        });
        picks.forEach((b, k) => { b.classList.toggle('on', k === cur); b.setAttribute('aria-selected', k === cur); });
        paused = false; restart();
    }
    function restart() {
        clearTimeout(timer);
        if (bar) { bar.style.transition = 'none'; bar.style.width = '0'; }
        if (reduced || paused || slides.length < 2) return;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (bar) { bar.style.transition = `width ${DWELL}ms linear`; bar.style.width = '100%'; }
        }));
        timer = setTimeout(() => show(cur + 1), DWELL);
    }
    root.addEventListener('click', e => {
        const go = e.target.closest('[data-tm-go]'), step = e.target.closest('[data-tm-step]');
        if (go) show(+go.dataset.tmGo);
        if (step) show(cur + +step.dataset.tmStep);
    });
    root.addEventListener('mouseenter', () => { paused = true; restart(); });
    root.addEventListener('mouseleave', () => { if (!root.querySelector('.tm-quote.open')) { paused = false; restart(); } });
    root.addEventListener('focusin', () => { paused = true; restart(); });
    // swipe on touch screens
    let x0 = null;
    root.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    root.addEventListener('touchend', e => {
        if (x0 === null) return;
        const dx = e.changedTouches[0].clientX - x0; x0 = null;
        if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1));
    });
    restart();
}

function buildNav(keys) {
    const ul = document.getElementById('nav-links');
    ul.innerHTML = keys.filter(k => !SECTIONS[k].hideInNav && document.getElementById(k))
        .map(k => `<li><a href="#${k}" data-nav="${k}">${SECTIONS[k].nav || SECTIONS[k].label}</a></li>`).join('');
}

function applyDefaultTheme(def) {
    let saved = null;
    try { saved = localStorage.getItem('theme'); } catch (e) { }
    if (!saved && (def === 'light' || def === 'dark')) document.documentElement.setAttribute('data-theme', def);
}

function currentTheme() {
    const t = document.documentElement.getAttribute('data-theme');
    if (t === 'light' || t === 'dark') return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 1800);
}

async function copyText(text) {
    try { await navigator.clipboard.writeText(text); }
    catch {
        const ta = Object.assign(document.createElement('textarea'), { value: text });
        document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
}

function wireUp() {
    // theme
    document.getElementById('theme-toggle').onclick = () => {
        const next = currentTheme() === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem('theme', next); } catch (e) { }
    };

    // mobile menu
    const menuBtn = document.getElementById('menu-toggle');
    const links = document.getElementById('nav-links');
    menuBtn.onclick = () => {
        const open = links.classList.toggle('open');
        menuBtn.setAttribute('aria-expanded', open);
    };
    links.addEventListener('click', e => {
        if (e.target.closest('a')) { links.classList.remove('open'); menuBtn.setAttribute('aria-expanded', false); }
    });

    // scroll: progress bar, nav border, scrollspy
    const nav = document.getElementById('nav'), bar = document.getElementById('progress-bar');
    const onScroll = () => {
        const h = document.documentElement;
        bar.style.transform = `scaleX(${h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight)})`;
        nav.classList.toggle('scrolled', h.scrollTop > 8);
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    const spy = new IntersectionObserver(entries => {
        entries.forEach(e => {
            if (!e.isIntersecting) return;
            document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === e.target.id));
        });
    }, { rootMargin: '-45% 0px -50% 0px' });
    document.querySelectorAll('main section[id]').forEach(s => spy.observe(s));

    // reveal on scroll + count-up
    const rev = new IntersectionObserver(entries => {
        entries.forEach(e => {
            if (!e.isIntersecting) return;
            e.target.classList.add('in');
            e.target.querySelectorAll?.('[data-count]').forEach(countUp);
            rev.unobserve(e.target);
        });
    }, { rootMargin: '0px 0px -8% 0px' });
    document.querySelectorAll('.reveal').forEach(el => rev.observe(el));

    // project filters
    document.querySelectorAll('.filter').forEach(b => b.onclick = () => {
        document.querySelectorAll('.filter').forEach(x => x.setAttribute('aria-pressed', x === b));
        const f = b.dataset.filter;
        document.querySelectorAll('.project').forEach(p => {
            const show = f === '*' || p.dataset.cat === f;
            p.classList.toggle('hidden', !show);
            if (show) p.classList.add('in');
        });
    });

    // project modal
    const dlg = document.getElementById('project-modal');
    document.getElementById('projects')?.addEventListener('click', e => {
        const card = e.target.closest('[data-project]');
        if (card) openProject(card.dataset.project);
    });
    dlg.addEventListener('click', e => {
        if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
        const go = e.target.closest('[data-goto]');
        if (go) openProject(go.dataset.goto);
    });
    dlg.addEventListener('close', () => {
        if (location.hash.startsWith('#project/')) history.replaceState(null, '', '#research');
    });
    document.addEventListener('keydown', e => {
        if (!dlg.open) return;
        if (e.key === 'ArrowRight') dlg.querySelector('.modal-nav button:last-child')?.click();
        if (e.key === 'ArrowLeft') dlg.querySelector('.modal-nav button:first-child')?.click();
    });
    const openFromHash = () => {
        const m = location.hash.match(/^#project\/(.+)$/);
        if (m) openProject(decodeURIComponent(m[1]), false);
    };
    addEventListener('hashchange', openFromHash);
    openFromHash();

    // publications
    drawPublications();
    const search = document.getElementById('pub-search');
    search?.addEventListener('input', drawPublications);
    document.querySelectorAll('.seg button').forEach(b => b.onclick = () => {
        document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', x === b));
        drawPublications();
    });
    document.addEventListener('keydown', e => {
        if (e.key === '/' && search && !/input|textarea/i.test(document.activeElement.tagName) && !dlg.open) {
            e.preventDefault(); search.focus();
            search.scrollIntoView({ block: 'center' });
        }
    });

    // copy buttons (citations, email)
    document.addEventListener('click', async e => {
        const shot = e.target.closest('[data-shot]');
        if (shot) {
            const x = list(state.data.gallery)[+shot.dataset.shot], lb = document.getElementById('lightbox');
            if (x && lb) {
                const img = lb.querySelector('img');
                img.src = x.image; img.alt = x.caption || '';
                lb.showModal();
            }
        }
        const lbx = document.getElementById('lightbox');
        if (lbx?.open && (e.target === lbx || e.target.closest('[data-lightbox-close]'))) lbx.close();
        const t = e.target.closest('[data-pubs-toggle]');
        if (t) {
            state.pubsAll = !state.pubsAll;
            drawPublications();
            if (!state.pubsAll) document.getElementById('publications')?.scrollIntoView({ block: 'start' });
        }
        const m = e.target.closest('[data-copy]');
        if (m) { await copyText(m.dataset.copy); toast('Email address copied'); }
    });

    // scroll to hash target after async render
    if (location.hash && !location.hash.startsWith('#project/')) {
        document.getElementById(location.hash.slice(1))?.scrollIntoView();
    }
}

function countUp(el) {
    const raw = el.dataset.count;
    const m = String(raw).match(/^(\d+)(.*)$/);
    if (!m || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = +m[1], suffix = m[2];
    if (target < 2) return;
    const t0 = performance.now(), dur = 1100;
    const tick = now => {
        const k = Math.min(1, (now - t0) / dur);
        el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))) + suffix;
        if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

/* ================================================================ */
/*  live reload — only when previewing on your own computer         */
/* ================================================================ */
function devLiveReload() {
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
    const files = ['content.yml', 'publications.json', 'index.html', 'assets/css/site.css', 'assets/js/app.js', 'assets/js/hero.js'];
    const last = {};
    const check = async () => {
        for (const f of files) {
            try {
                const r = await fetch(f, { cache: 'no-store' });
                const txt = await r.text();
                if (last[f] !== undefined && last[f] !== txt) {
                    if (f.endsWith('.css')) {
                        const link = document.querySelector('link[href^="assets/css/site.css"]');
                        link.href = `assets/css/site.css?v=${Date.now()}`;
                    } else {
                        sessionStorage.setItem('scrollY', scrollY);
                        location.reload();
                        return;
                    }
                }
                last[f] = txt;
            } catch (e) { }
        }
        setTimeout(check, 1000);
    };
    const y = sessionStorage.getItem('scrollY');
    if (y) { sessionStorage.removeItem('scrollY'); requestAnimationFrame(() => scrollTo(0, +y)); }
    check();
    console.info('%cLive reload on — edits to content.yml appear automatically.', 'color:#0f766e');
}
