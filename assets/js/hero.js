// Interactive "neural lab" hero.
// One shared state drives three linked views:
//   • a live multi-channel EEG panel with BCI modes and band-power bars
//   • a 3D point-cloud brain (drag to rotate, click to evoke a response)
//   • an EEG headset drawn on the portrait whose electrodes pulse with their channel

const CH = [
    { id: 'T7', name: 'Left temporal', region: 'temporal', hemi: -1, color: '#5eead4' },
    { id: 'C5', name: 'Left motor (lateral)', region: 'motor', hemi: -1, color: '#38bdf8' },
    { id: 'C3', name: 'Left motor cortex — right hand', region: 'motor', hemi: -1, color: '#818cf8' },
    { id: 'Cz', name: 'Vertex — midline motor', region: 'motor', hemi: 0, color: '#c084fc' },
    { id: 'C4', name: 'Right motor cortex — left hand', region: 'motor', hemi: 1, color: '#e879f9' },
    { id: 'C6', name: 'Right motor (lateral)', region: 'motor', hemi: 1, color: '#f472b6' },
    { id: 'T8', name: 'Right temporal', region: 'temporal', hemi: 1, color: '#fb923c' },
];

const REGIONS = {
    frontal: { label: 'Frontal', color: '#22d3ee' },
    motor: { label: 'Motor', color: '#a78bfa' },
    parietal: { label: 'Parietal', color: '#f472b6' },
    temporal: { label: 'Temporal', color: '#34d399' },
    occipital: { label: 'Occipital', color: '#fb923c' },
    cerebellum: { label: 'Cerebellum', color: '#facc15' },
};

const BANDS = [
    { k: 'δ', hz: 2, color: '#38bdf8' },
    { k: 'θ', hz: 6, color: '#818cf8' },
    { k: 'α', hz: 10, color: '#5eead4' },
    { k: 'β', hz: 20, color: '#f472b6' },
    { k: 'γ', hz: 38, color: '#fb923c' },
];

const MODES = {
    rest: {
        label: 'Relaxed', sub: 'α', color: '#5eead4',
        bands: [.35, .35, 1, .2, .06],
        regions: { occipital: .95, parietal: .45, frontal: .15, motor: .25, temporal: .25, cerebellum: .2 },
        text: 'Eyes-closed rest — strong <b>alpha (8–12 Hz)</b> rhythm from posterior cortex.',
    },
    focus: {
        label: 'Focused', sub: 'β', color: '#f472b6',
        bands: [.2, .3, .25, .9, .32],
        regions: { frontal: .95, parietal: .55, motor: .35, temporal: .3, occipital: .25, cerebellum: .25 },
        text: 'Focused attention — <b>beta</b> activity rises over frontal regions as alpha drops.',
    },
    motor: {
        label: 'Motor imagery', sub: 'μ', color: '#818cf8',
        bands: [.3, .3, .9, .45, .1],
        regions: { motor: .2, motorL: 1, frontal: .35, parietal: .3, temporal: .2, occipital: .2, cerebellum: .55 },
        erd: { C3: .12, C5: .4 },
        text: 'Decoded: <b>right-hand motor imagery</b> — μ-rhythm desynchronisation at C3.',
    },
    p300: {
        label: 'Stimulus', sub: 'P300', color: '#fb923c',
        bands: [.45, .4, .55, .3, .1],
        regions: { parietal: .7, occipital: .6, frontal: .3, motor: .3, temporal: .3, cerebellum: .2 },
        text: 'Stimulus-locked <b>P300</b> — a positive deflection ~300 ms after each flash.',
    },
};
const MODE_KEYS = Object.keys(MODES);

export function startHero(root, opts = {}) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const S = {
        mode: 'rest',
        auto: !reduced,
        lastSwitch: 0,
        bands: [...MODES.rest.bands],          // smoothed band weights
        erd: Object.fromEntries(CH.map(c => [c.id, 1])),
        regionAct: {},                          // smoothed region activations
        hoverCh: null,
        hoverRegion: null,
        events: [],                             // evoked responses (time in s)
        conf: .9,
    };
    Object.keys(REGIONS).forEach(k => (S.regionAct[k] = .3));
    S.regionAct.motorL = .3; S.regionAct.motorR = .3;

    const sig = initSignals(root.querySelector('#sig-canvas'), S);
    const brain = initBrain(root.querySelector('#brain-canvas'), S);
    const head = initHeadset(root.querySelector('#portrait-stage'), S, opts.head);
    const bands = initBands(root.querySelector('#bands'));
    const readout = root.querySelector('#readout');
    const confBar = root.querySelector('#conf-bar');
    const confNum = root.querySelector('#conf-num');

    // ---- modes ----
    const modeBtns = [...root.querySelectorAll('[data-mode]')];
    function setMode(m, user) {
        S.mode = m;
        S.lastSwitch = performance.now() / 1000;
        if (user) S.auto = false;
        modeBtns.forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === m));
        readout.innerHTML = MODES[m].text;
        if (m === 'p300') fireEvent();
    }
    modeBtns.forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode, true)));

    function fireEvent() {
        S.events.push(performance.now() / 1000);
        if (S.events.length > 6) S.events.shift();
        brain.burst();
    }
    S.fireEvent = fireEvent;

    // ---- region chips ----
    root.querySelectorAll('[data-region]').forEach(el => {
        el.addEventListener('mouseenter', () => { S.hoverRegion = el.dataset.region; });
        el.addEventListener('mouseleave', () => { S.hoverRegion = null; });
        el.addEventListener('click', () => { S.hoverRegion = el.dataset.region; brain.burst(el.dataset.region); S.auto = false; });
    });

    // ---- background spotlight ----
    const stage = root.querySelector('.hero-stage');
    stage.addEventListener('pointermove', e => {
        const r = stage.getBoundingClientRect();
        stage.style.setProperty('--mx', `${e.clientX - r.left}px`);
        stage.style.setProperty('--my', `${e.clientY - r.top}px`);
    });

    // ---- main loop ----
    let running = false, raf = 0, last = performance.now() / 1000, visible = true;
    function frame(nowMs) {
        const now = nowMs / 1000;
        const dt = Math.min(.05, now - last);
        last = now;
        update(now, dt);
        sig.draw(now, dt);
        brain.draw(now, dt);
        head.draw(now);
        bands.draw(S);
        if (running) raf = requestAnimationFrame(frame);
    }

    function update(now, dt) {
        const M = MODES[S.mode];
        // autoplay through modes until the visitor interacts
        if (S.auto && now - S.lastSwitch > 6) {
            setMode(MODE_KEYS[(MODE_KEYS.indexOf(S.mode) + 1) % MODE_KEYS.length]);
        }
        if (S.mode === 'p300' && now - (S.events[S.events.length - 1] || 0) > 1.4) fireEvent();

        const k = 1 - Math.pow(.02, dt);      // smoothing
        S.bands = S.bands.map((v, i) => v + (M.bands[i] - v) * k);
        CH.forEach(c => { S.erd[c.id] += (((M.erd || {})[c.id] ?? 1) - S.erd[c.id]) * k; });
        const target = { ...M.regions };
        if (target.motorL === undefined) target.motorL = target.motor;
        if (target.motorR === undefined) target.motorR = target.motor;
        if (S.hoverRegion) {
            target[S.hoverRegion] = 1;
            if (S.hoverRegion === 'motor') target.motorL = target.motorR = 1;
        }
        if (S.hoverCh) {
            const c = CH.find(x => x.id === S.hoverCh);
            if (c.region === 'motor') {
                if (c.hemi <= 0) target.motorL = 1;
                if (c.hemi >= 0) target.motorR = 1;
            } else target[c.region] = 1;
        }
        for (const r in S.regionAct) S.regionAct[r] += ((target[r] ?? .2) - S.regionAct[r]) * k;
        S.conf += ((.86 + .1 * Math.sin(now * .7) + (Math.random() - .5) * .03) - S.conf) * .05;
        confBar.style.width = `${Math.round(S.conf * 100)}%`;
        if (confNum) confNum.textContent = `${Math.round(S.conf * 100)}%`;
    }

    function start() {
        if (running || !visible || document.hidden) return;
        if (reduced) { frame(performance.now()); return; }
        running = true;
        last = performance.now() / 1000;
        raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; cancelAnimationFrame(raf); }

    new IntersectionObserver(([e]) => { visible = e.isIntersecting; visible ? start() : stop(); }).observe(stage);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    const ro = new ResizeObserver(() => { sig.resize(); brain.resize(); head.layout(); if (!running) frame(performance.now()); });
    ro.observe(stage);

    setMode('rest');
    S.lastSwitch = performance.now() / 1000;
    if (reduced) { for (let i = 0; i < 300; i++) sig.step(1 / 60); }
    start();
}

/* ================================================================== */
/*  Signals                                                            */
/* ================================================================== */
function initSignals(canvas, S) {
    const ctx = canvas.getContext('2d');
    const SPS = 125;                       // samples per second (display)
    const DX = 2.2;                        // px per sample
    let W = 0, H = 0, N = 0, dpr = 1;
    let buf = [], head = 0, acc = 0, tSig = performance.now() / 1000;
    const rnd = mulberry32(11);
    const ph = CH.map(() => BANDS.map(() => rnd() * 6.28));
    const fj = CH.map(() => BANDS.map(() => .92 + rnd() * .16));
    const noise = CH.map(() => 0);

    function resize() {
        const r = canvas.getBoundingClientRect();
        if (!r.width) return;
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = r.width; H = r.height;
        canvas.width = W * dpr; canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const n = Math.ceil(W / DX) + 2;
        if (n !== N) {
            const old = buf; N = n;
            buf = CH.map((_, i) => {
                const a = new Float32Array(N);
                if (old[i]) for (let j = 0; j < N; j++) a[j] = old[i][(head + j) % old[i].length] || 0;
                return a;
            });
            head = 0;
        }
    }

    function sample(i, t) {
        const c = CH[i];
        let v = 0;
        for (let b = 0; b < BANDS.length; b++) {
            let w = S.bands[b];
            if (b === 2) w *= S.erd[c.id] * (.7 + .3 * Math.sin(t * 1.3 + i)); // waxing/waning alpha/mu
            v += w * Math.sin(ph[i][b] + 6.283 * BANDS[b].hz * fj[i][b] * t) * (b === 4 ? .5 : 1);
        }
        noise[i] = noise[i] * .85 + (Math.random() - .5) * .5;
        v += noise[i] * .45;
        for (const e of S.events) {               // evoked response (N200 → P300)
            const d = t - e;
            if (d > 0 && d < .8) {
                const lat = c.region === 'motor' && c.hemi === 0 ? 1 : .7;
                v += lat * (2.4 * Math.exp(-(((d - .3) / .07) ** 2)) - .9 * Math.exp(-(((d - .2) / .035) ** 2)));
            }
        }
        return v;
    }

    function step(dt) {
        if (!N) return;
        acc += dt * SPS;
        while (acc >= 1) {
            acc -= 1;
            tSig += 1 / SPS;
            for (let i = 0; i < CH.length; i++) buf[i][head] = sample(i, tSig);
            head = (head + 1) % N;
        }
    }

    function latest(i) {
        if (!N) return 0;
        const a = buf[i];
        let m = 0;
        for (let k = 1; k <= 6; k++) m = Math.max(m, Math.abs(a[(head - k + N) % N]));
        return m;
    }

    function draw(now, dt) {
        step(dt);
        if (!W) return;
        ctx.clearRect(0, 0, W, H);
        const n = CH.length, lane = H / n, amp = lane * .24;

        // time grid
        ctx.strokeStyle = 'rgba(255,255,255,.05)';
        ctx.lineWidth = 1;
        const off = (tSig * SPS * DX) % (SPS * DX * .25);
        for (let x = W - off; x > 0; x -= SPS * DX * .25) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        }
        // stimulus markers
        for (const e of S.events) {
            const x = W - (tSig - e) * SPS * DX;
            if (x > 0 && x < W) {
                ctx.strokeStyle = 'rgba(251,146,60,.55)';
                ctx.setLineDash([3, 4]);
                ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
                ctx.setLineDash([]);
            }
        }

        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.lineJoin = 'round';
        for (let i = 0; i < n; i++) {
            const c = CH[i];
            const y0 = lane * (i + .5);
            const hl = S.hoverCh === c.id;
            const dim = S.hoverCh && !hl;
            const g = ctx.createLinearGradient(0, 0, W, 0);
            g.addColorStop(0, hexA(c.color, 0));
            g.addColorStop(.25, hexA(c.color, dim ? .15 : .55));
            g.addColorStop(1, hexA(c.color, dim ? .3 : 1));
            ctx.strokeStyle = g;
            ctx.lineWidth = hl ? 2.2 : 1.3;
            if (hl) { ctx.shadowColor = c.color; ctx.shadowBlur = 10; }
            ctx.beginPath();
            for (let j = 0; j < N; j++) {
                const v = buf[i][(head + j) % N];
                const x = j * DX, y = y0 - v * amp;
                j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.stroke();
            ctx.shadowBlur = 0;
            ctx.fillStyle = hexA(c.color, dim ? .4 : .95);
            ctx.fillText(c.id, 8, y0 - lane * .22);
        }
        // leading-edge glow
        const lg = ctx.createLinearGradient(W - 30, 0, W, 0);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(1, 'rgba(255,255,255,.08)');
        ctx.fillStyle = lg; ctx.fillRect(W - 30, 0, 30, H);
    }

    canvas.addEventListener('pointermove', e => {
        const r = canvas.getBoundingClientRect();
        const i = Math.floor((e.clientY - r.top) / (r.height / CH.length));
        S.hoverCh = CH[Math.max(0, Math.min(CH.length - 1, i))].id;
    });
    canvas.addEventListener('pointerleave', () => { S.hoverCh = null; });
    canvas.addEventListener('click', () => { S.fireEvent(); });

    resize();
    return { draw, resize, step, latest };
}

/* ================================================================== */
/*  Band-power bars                                                    */
/* ================================================================== */
function initBands(el) {
    el.innerHTML = BANDS.map(b => `<div class="band-bar" style="--bc:${b.color}"><span></span><b>${b.k}</b></div>`).join('');
    const bars = [...el.querySelectorAll('span')];
    let t = 0;
    return {
        draw(S) {
            if (++t % 4) return;
            const max = Math.max(...S.bands);
            bars.forEach((s, i) => {
                const v = S.bands[i] / max * (.82 + Math.random() * .18);
                s.style.height = `${Math.max(8, v * 100)}%`;
            });
        },
    };
}

/* ================================================================== */
/*  3D point-cloud brain                                               */
/* ================================================================== */
function initBrain(canvas, S) {
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1;
    const rnd = mulberry32(5);
    const P = [];

    // cerebrum: two hemispheres, folded surface + some interior points
    for (let n = 0; n < 2600; n++) {
        const u = rnd() * 2 - 1, th = rnd() * 6.283;
        const s = Math.sqrt(1 - u * u);
        let x = s * Math.cos(th), y = u, z = s * Math.sin(th);
        const fold = 1 + .05 * Math.sin(11 * th + 3 * u) * Math.sin(9 * u + 2 * th);
        const depth = rnd() < .9 ? 1 : .6 + rnd() * .35;
        x *= .7 * fold * depth; y *= .62 * fold * depth; z *= .95 * fold * depth;
        if (y < -.28) y = -.28 + (y + .28) * .45;          // flatter base
        if (z > .3) y -= (z - .3) * .25;                    // sloping frontal lobe
        if (z > -.4 && z < .35 && y < -.05) y -= .14 * Math.min(1, Math.abs(x) / .6); // temporal lobes hang lower
        if (z < -.55 && y < -.1) y = -.1 + (y + .1) * .5;   // tuck occipital above cerebellum
        x += Math.sign(x || 1) * .05;                       // longitudinal fissure
        if (Math.abs(x) < .07) continue;
        P.push(mk(x, y, z));
    }
    // cerebellum
    for (let n = 0; n < 420; n++) {
        const u = rnd() * 2 - 1, th = rnd() * 6.283, s = Math.sqrt(1 - u * u);
        P.push(mk(s * Math.cos(th) * .42, -.42 + u * .16, -.62 + s * Math.sin(th) * .24, 'cerebellum'));
    }
    // brainstem
    for (let n = 0; n < 50; n++) {
        const a = rnd() * 6.283, h = rnd();
        P.push(mk(Math.cos(a) * .09, -.45 - h * .45, -.25 + Math.sin(a) * .09 - h * .1, 'cerebellum'));
    }

    function mk(x, y, z, region) {
        if (!region) {
            if (z > .32) region = 'frontal';
            else if (z > .02 && y > -.15) region = 'motor';
            else if (z < -.55) region = 'occipital';
            else if (y < -.12) region = 'temporal';
            else if (z <= .02) region = 'parietal';
            else region = 'temporal';
        }
        return { x, y, z, region, hemi: x < 0 ? -1 : 1, tw: rnd() * 6.28, sx: 0, sy: 0, sz: 0 };
    }

    // nearest neighbours for synapse sparks
    const nb = P.map((p, i) => {
        const near = [];
        for (let j = 0; j < P.length; j++) {
            if (j === i) continue;
            const q = P[j], d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2;
            if (d < .025) near.push(j);
            if (near.length > 5) break;
        }
        return near;
    });

    let rotY = -1.3, rotX = .2, vel = 0, drag = null, moved = 0, sway = 0;
    const sparks = [];
    let burstT = -9, burstRegion = null;

    function resize() {
        const r = canvas.getBoundingClientRect();
        if (!r.width) return;
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = r.width; H = r.height;
        canvas.width = W * dpr; canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function act(p) {
        if (p.region === 'motor') return p.hemi < 0 ? S.regionAct.motorL : S.regionAct.motorR;
        return S.regionAct[p.region] ?? .2;
    }

    function burst(region) {
        burstT = performance.now() / 1000;
        burstRegion = region || null;
    }

    function draw(now, dt) {
        if (!W) return;
        if (!drag) { rotY += vel * dt; sway += dt; }
        vel *= Math.pow(.25, dt);                              // drag momentum fades out
        const yaw = rotY + Math.sin(sway * .35) * .75;          // gentle sway around the side view
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(rotX), sx = Math.sin(rotX);
        const scale = Math.min(W * .5, H * .62), ox = W / 2, oy = H * .52;

        ctx.clearRect(0, 0, W, H);
        const halo = ctx.createRadialGradient(ox, oy, 0, ox, oy, scale * 1.1);
        halo.addColorStop(0, 'rgba(129,140,248,.18)');
        halo.addColorStop(1, 'rgba(129,140,248,0)');
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';

        for (const p of P) {
            const x1 = p.x * cy + p.z * sy, z1 = -p.x * sy + p.z * cy;
            const y2 = p.y * cx - z1 * sx, z2 = p.y * sx + z1 * cx;
            const f = 2.6 / (2.6 - z2);
            p.sx = ox + x1 * scale * f; p.sy = oy - y2 * scale * f; p.sz = z2;
        }

        const bAge = now - burstT;
        for (const p of P) {
            let a = act(p);
            if (bAge < 1.2) {
                const wave = Math.exp(-(((Math.hypot(p.x, p.y, p.z) - bAge * 1.4) / .18) ** 2));
                a += wave * (burstRegion && p.region !== burstRegion ? .25 : 1);
            }
            const flick = .75 + .25 * Math.sin(now * (3 + a * 6) + p.tw);
            const depth = (p.sz + 1) / 2;                       // 0 back → 1 front
            const alpha = (.3 + a * .7 * flick) * (.4 + depth * .6);
            const r = (1.1 + depth * 1.4) * (1 + a * .45);
            ctx.fillStyle = hexA(REGIONS[p.region].color, Math.min(1, alpha));
            ctx.fillRect(p.sx - r / 2, p.sy - r / 2, r, r);
        }

        // synapse sparks
        const spawn = 30 * dt * (1 + (bAge < 1 ? 4 : 0));
        for (let s = 0; s < spawn * 3; s++) {
            const i = (Math.random() * P.length) | 0;
            const p = P[i];
            if (Math.random() > act(p) * .6 || !nb[i].length) continue;
            sparks.push({ a: i, b: nb[i][(Math.random() * nb[i].length) | 0], t: now });
        }
        ctx.lineWidth = 1;
        for (let s = sparks.length - 1; s >= 0; s--) {
            const sp = sparks[s], age = now - sp.t;
            if (age > .45) { sparks.splice(s, 1); continue; }
            const p = P[sp.a], q = P[sp.b];
            ctx.strokeStyle = hexA(REGIONS[p.region].color, (1 - age / .45) * .9);
            ctx.beginPath(); ctx.moveTo(p.sx, p.sy); ctx.lineTo(q.sx, q.sy); ctx.stroke();
            ctx.fillStyle = `rgba(255,255,255,${(1 - age / .45) * .9})`;
            ctx.fillRect(q.sx - 1, q.sy - 1, 2, 2);
        }
        if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
        ctx.globalCompositeOperation = 'source-over';
    }

    canvas.addEventListener('pointerdown', e => {
        drag = { x: e.clientX, y: e.clientY, t: performance.now() };
        moved = 0;
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        moved += Math.abs(dx) + Math.abs(dy);
        rotY += dx * .012;
        rotX = Math.max(-1.1, Math.min(1.1, rotX + dy * .008));
        const dtm = Math.max(1, performance.now() - drag.t);
        vel = dx * .012 / (dtm / 1000) * .25;
        drag = { x: e.clientX, y: e.clientY, t: performance.now() };
        S.auto = false;
    });
    const end = () => {
        if (drag && moved < 6) { S.fireEvent(); }
        drag = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', () => { drag = null; });

    resize();
    return { draw, resize, burst };
}

/* ================================================================== */
/*  EEG headset over the portrait                                      */
/* ================================================================== */
function initHeadset(stage, S, cfg = {}) {
    const img = stage.querySelector('img');
    const svg = stage.querySelector('#headset');
    const wrap = stage.querySelector('#electrodes');
    const head = { x: .49, y: .27, rx: .25, ry: .22, ...cfg };

    wrap.innerHTML = CH.map(c => `
        <button class="electrode" type="button" data-ch="${c.id}" style="--ec:${c.color}" aria-label="${c.id}: ${c.name}">
            <span class="core"></span><span class="lbl">${c.id}</span><span class="tip">${c.name}</span>
        </button>`).join('');
    const els = [...wrap.querySelectorAll('.electrode')];
    els.forEach(el => {
        el.addEventListener('mouseenter', () => { S.hoverCh = el.dataset.ch; el.classList.add('on'); });
        el.addEventListener('mouseleave', () => { S.hoverCh = null; el.classList.remove('on'); });
        el.addEventListener('focus', () => { S.hoverCh = el.dataset.ch; });
        el.addEventListener('blur', () => { S.hoverCh = null; });
        el.addEventListener('click', () => { S.auto = false; S.fireEvent(); });
    });

    let box = null;
    function layout() {
        const w = stage.clientWidth, h = stage.clientHeight;
        const iw = img.naturalWidth || 984, ih = img.naturalHeight || 1310;
        const sc = Math.max(w / iw, h / ih);
        const dw = iw * sc, dh = ih * sc;
        const ox = (w - dw) * .5, oy = (h - dh) * .18;      // matches object-position: 50% 18%
        const cx = ox + head.x * dw, cy = oy + head.y * dh;
        const rx = head.rx * dw, ry = head.ry * dh;
        box = { w, h, cx, cy, rx, ry };

        const a0 = 195 * Math.PI / 180, a1 = 345 * Math.PI / 180;
        const pts = CH.map((_, i) => {
            const a = a0 + (a1 - a0) * (i / (CH.length - 1));
            return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
        });
        els.forEach((el, i) => { el.style.left = `${pts[i][0]}px`; el.style.top = `${pts[i][1]}px`; });

        const arc = (r1, r2) => {
            const s = [cx + r1 * Math.cos(a0 - .12), cy + r2 * Math.sin(a0 - .12)];
            const e = [cx + r1 * Math.cos(a1 + .12), cy + r2 * Math.sin(a1 + .12)];
            return `M${s[0]},${s[1]} A${r1},${r2} 0 0 1 ${e[0]},${e[1]}`;
        };
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.innerHTML = `
            <defs><linearGradient id="bandGrad" x1="0" x2="1">
                ${CH.map((c, i) => `<stop offset="${i / (CH.length - 1)}" stop-color="${c.color}"/>`).join('')}
            </linearGradient></defs>
            <path class="band-glow" d="${arc(rx, ry)}"/>
            <path class="band" d="${arc(rx, ry)}"/>
            <path class="band" d="${arc(rx * .55, ry * .5)}" style="opacity:.35"/>`;
    }
    if (img.complete) layout(); else img.addEventListener('load', layout);

    // 3D tilt + glare following the cursor
    const panel = stage.closest('.portrait-panel');
    panel.addEventListener('pointermove', e => {
        const r = stage.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5;
        stage.style.transform = `perspective(900px) rotateY(${px * 7}deg) rotateX(${-py * 7}deg)`;
        stage.style.setProperty('--gx', `${(px + .5) * 100}%`);
        stage.style.setProperty('--gy', `${(py + .5) * 100}%`);
    });
    panel.addEventListener('pointerleave', () => { stage.style.transform = ''; });

    let sigRef = null;
    return {
        layout,
        draw() {
            if (!box) return;
            if (!sigRef) sigRef = S;
            els.forEach((el, i) => {
                const c = CH[i];
                // electrode size follows band power at that site (+ evoked responses)
                const now = performance.now() / 1000;
                let e = 0;
                for (const t of S.events) { const d = now - t; if (d > .2 && d < .6) e = Math.max(e, 1 - Math.abs(d - .35) / .25); }
                const pow = (S.bands[2] * S.erd[c.id] + S.bands[3]) * .5;
                const amp = 1 + pow * .35 * (.6 + .4 * Math.sin(now * 9 + i * 1.7)) + e * .5;
                el.style.setProperty('--amp', amp.toFixed(3));
            });
        },
    };
}

/* ================================================================== */
function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

export { MODES, REGIONS };
