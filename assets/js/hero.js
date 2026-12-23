// Page-wide BCI backdrop.
// A fixed canvas behind the whole site that evolves as you scroll through
// the main sections:
//   hero          → stage 0  interactive brain with neuronal firing
//   about         → stage 1  brain settles into a head; EEG cap appears
//   research      → stage 2  signal acquisition: cables → amplifier → EEG
//   publications  → stage 3  decoding: band powers → neural network → attention index
//   software ...  → stage 4  closed loop: cognitive neurofeedback training (a tree
//                            grows with sustained focus) feeds back to the user
// Everything is drawn in "world" coordinates; a camera glides between
// per-stage views. Colours follow the light / dark theme.

const DARK = {
    neural: [103, 232, 249], neural2: [94, 234, 212], decode: [167, 139, 250], action: [251, 191, 36],
    ink: [226, 232, 240], muted: [148, 163, 184], bg: [5, 8, 15], panel: '#111a2b', panel2: '#0c1424',
    spark: [255, 255, 255], grid: 'rgba(148,163,184,.05)', glow: 'rgba(34, 64, 92, .35)', additive: true,
};
const LIGHT = {
    neural: [8, 145, 178], neural2: [13, 148, 136], decode: [124, 58, 237], action: [217, 119, 6],
    ink: [30, 41, 59], muted: [100, 116, 139], bg: [247, 246, 242], panel: '#ffffff', panel2: '#f1f5f9',
    spark: [15, 23, 42], grid: 'rgba(100,116,139,.07)', glow: 'rgba(14, 116, 144, .08)', additive: false,
};
let C = DARK;

const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = t => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const ramp = (s, a, b) => smooth(clamp((s - a) / (b - a)));   // 0→1 as s goes a→b

const S = 150;                                                 // brain radius in world units
const ELECTRODES = ['O1', 'P3', 'Pz', 'Cz', 'FCz', 'Fz', 'AF3', 'Fp1'];
const HOT = new Set([2, 4, 5]);            // Pz, FCz, Fz: parietal alpha and frontal-midline theta track attention
const VIEWS = [
    { x: 0, y: 10, w: 290, h: 245 },
    { x: 10, y: 45, w: 470, h: 480 },
    { x: 340, y: 40, w: 1150, h: 580 },
    { x: 900, y: 50, w: 1150, h: 480 },
    { x: 880, y: 75, w: 2250, h: 640 },
];
// Phones are too narrow to show the whole pipeline legibly, so the camera tracks the story
// instead: head → amplifier & raw EEG → features & decoder, then pulls back to show the full loop.
const VIEWS_M = [
    VIEWS[0],
    VIEWS[1],
    { x: 595, y: 40, w: 640, h: 520 },
    { x: 1220, y: 40, w: 700, h: 520 },
    { x: 895, y: 120, w: 2180, h: 600 },                  // finale: the whole closed loop
];
// The pipeline (amplifier → app) is laid out in its own coordinates below and drawn scaled up by
// PIPE.k so it sits at the same scale as the head, anchored at eye level just in front of the face.
const PIPE = { k: 1.7, ox: 316, oy: -40, wx: 300, wy: 40 };
const toWorld = (x, y) => [PIPE.wx + (x - PIPE.ox) * PIPE.k, PIPE.wy + (y - PIPE.oy) * PIPE.k];
const AMP = { x: 378, y: -40, w: 124, h: 76 };
const TRACE = { x0: 476, x1: 660, y0: -100, y1: 20 };
const FILTER = { x: 700, y: -40, w: 64, h: 52 };
const NN = [{ x: 790, n: 6 }, { x: 845, n: 5 }, { x: 900, n: 3 }];
const OUT = { x: 990, y: -40, w: 118, h: 44 };
const APP = { x: 1180, y: -40, w: 200, h: 136 };
const ATTENTION = [.86, .91, .58, .83, .46, .93, .79];    // per-cycle attention level the decoder will read out
const FEEDBACK = { cx: 1085, cy: 30, rx: 865, ry: 300, a0: 0, a1: Math.PI * .97 }; // loop under the pipeline: app → eye (world)

export function startBackdrop({ canvas, hero, anchors }) {
    const visual = hero.querySelector('.hero-visual');
    const ctx = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = 0, H = 0, dpr = 1, mobile = false;
    let stage = 0, stageTarget = 0, heroOut = 0;
    let pointer = { x: -1, y: -1, in: false };
    let lastT = performance.now() / 1000;
    let cycleStart = lastT, cmdIdx = -1, shownCmd = 'READY';
    let attIdx = 0, cycAtt = ATTENTION[0], att = .8, attShown = .8, growth = .6, growthT = .6, selectT = -9;
    let waveT = -9, waveX = 0, waveY = 0;

    const brain = makeBrain();
    const head = makeHead();
    const sig = makeSignals();

    function isDark() {
        const t = document.documentElement.getAttribute('data-theme');
        if (t === 'dark') return true;
        if (t === 'light') return false;
        return matchMedia('(prefers-color-scheme: dark)').matches;
    }

    /* ---------- sizing & scroll ---------- */
    function resize() {
        dpr = Math.min(devicePixelRatio || 1, 2);
        W = innerWidth; H = innerHeight;
        canvas.width = W * dpr; canvas.height = H * dpr;
        mobile = W < 760;
        readScroll();
        draw(performance.now() / 1000, 0);
    }

    // Each anchor section moves the story one stage forward as it scrolls into view.
    function readScroll() {
        let s = 0;
        // each scene break moves the story one stage forward as it scrolls up the screen,
        // finishing while the break is in full view
        let show = 0;
        anchors.forEach(el => {
            const r = el.getBoundingClientRect();
            s += clamp((H * .85 - r.top) / (H * .5));
            // how centred the break is on screen: 1 = the scene is fully on show
            show = Math.max(show, clamp(1 - Math.abs(r.top + r.height / 2 - H / 2) / (H * .5)));
        });
        stageTarget = Math.min(4, s);
        const hr = hero.getBoundingClientRect();
        heroOut = clamp(-hr.top / (hr.height * .7));
        // full strength in the hero and in scene breaks; quieter behind section content
        const behind = C === DARK ? .5 : .4;
        canvas.style.opacity = Math.max(lerp(1, behind, heroOut), lerp(behind, 1, smooth(show))).toFixed(3);
    }
    addEventListener('scroll', readScroll, { passive: true });
    addEventListener('resize', resize);

    /* ---------- pointer (canvas sits behind the page, so listen on window) ---------- */
    addEventListener('pointermove', e => { pointer = { x: e.clientX, y: e.clientY, in: true }; }, { passive: true });
    document.addEventListener('pointerleave', () => { pointer.in = false; });
    hero.addEventListener('click', e => {
        if (e.target.closest('a, button, img')) return;
        waveT = performance.now() / 1000;
        waveX = e.clientX; waveY = e.clientY;
    });

    /* ---------- camera ---------- */
    function camera() {
        const i = Math.floor(clamp(stage, 0, 3.9999));
        const t = smooth(stage - i);
        const V = mobile ? VIEWS_M : VIEWS;
        const a = V[i], b = V[i + 1];
        const v = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) };
        // hero: the brain sits to the right of your portrait; afterwards the scene spans the page
        // hero: the brain fills the reserved .hero-visual box (right column on PC, above the name on phones)
        const r = visual && visual.getBoundingClientRect();
        const A = r && r.width > 40 ? { x: r.left, y: r.top, w: r.width, h: r.height }
            : { x: W * .55, y: 90, w: W * .42, h: H - 160 };
        const B = mobile ? { x: 10, y: 80, w: W - 20, h: H - 160 } : { x: W * .06, y: 100, w: W * .88, h: H - 160 };
        const k = ramp(stage, 0, 1);
        const av = { x: lerp(A.x, B.x, k), y: lerp(A.y, B.y, k), w: lerp(A.w, B.w, k), h: lerp(A.h, B.h, k) };
        const sc = Math.min(av.w / v.w, av.h / v.h);
        return { sc, ox: av.x + av.w / 2 - v.x * sc, oy: av.y + av.h / 2 - v.y * sc };
    }

    /* ---------- loop ---------- */
    let raf = 0, running = false;
    function frame(ms) {
        const t = ms / 1000, dt = Math.min(.05, t - lastT);
        lastT = t;
        stage += (stageTarget - stage) * Math.min(1, dt * 5);
        draw(t, dt);
        if (running) raf = requestAnimationFrame(frame);
    }
    function start() {
        if (running || document.hidden || reduced) return;
        running = true; lastT = performance.now() / 1000;
        raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; cancelAnimationFrame(raf); }
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    if (reduced) addEventListener('scroll', () => { stage = stageTarget; draw(performance.now() / 1000, 0); }, { passive: true });
    new MutationObserver(() => { readScroll(); if (!running) draw(performance.now() / 1000, 0); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    /* ---------- main draw ---------- */
    function draw(t, dt) {
        if (!W) return;
        C = isDark() ? DARK : LIGHT;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        drawBackdrop();

        const cam = camera();
        const loopOn = ramp(stage, 1.5, 2.1);
        // closed-loop cycle: intention → acquisition → decoding → command → feedback
        const T = 3.4;
        if (t - cycleStart > T) {
            cycleStart = t; attIdx = (attIdx + 1) % ATTENTION.length;
            cycAtt = clamp(ATTENTION[attIdx] + (Math.random() - .5) * .06, 0, .99);
        }
        const ph = (t - cycleStart) / T;
        // attention engages the frontoparietal network, more strongly on a focused cycle
        const intent = loopOn * (.35 + .65 * cycAtt) * Math.exp(-(((ph - .08) / .09) ** 2));
        if (loopOn > .5 && ph > .12 && sig.lastEvent < cycleStart) sig.event(cycleStart, cycAtt);
        // the decoder reads out the attention index ~60% into each cycle; focus grows the tree
        if (ph > .6 && cmdIdx !== Math.floor(cycleStart * 1000)) {
            cmdIdx = Math.floor(cycleStart * 1000);
            att = cycAtt; selectT = t;
            shownCmd = att >= .7 ? 'FOCUSED' : 'DRIFTING';
            growthT = att >= .7 ? growthT + .09 : growthT - .06;
            if (growthT > 1.02) growthT = .55;            // session complete: a new sapling
            growthT = clamp(growthT, .5, 1);
        }

        ctx.setTransform(dpr * cam.sc, 0, 0, dpr * cam.sc, dpr * cam.ox, dpr * cam.oy);
        const px = 1 / cam.sc;

        const sHead = ramp(stage, .25, 1);
        const sCap = ramp(stage, .75, 1.15);
        const sAcq = ramp(stage, 1.3, 2);
        const sDec = ramp(stage, 2.3, 3);
        const sLoop = ramp(stage, 3.3, 4);

        if (sLoop > 0) drawFeedback(t, ph, sLoop, px);
        if (sAcq > 0) drawCables(ph, sAcq, px);
        if (sHead > 0) drawHead(sHead, px);
        drawBrain(t, dt, cam, intent, sHead, px);
        if (sCap > 0) drawElectrodes(ph, sCap, loopOn, px);
        if (sAcq > 0) pipe(px, q => drawAmp(t, sAcq, q));
        const fade = .85 * ramp(stage, 2.2, 2.8) * (1 - ramp(stage, 3.2, 3.8));
        if (fade > 0) {
            const [f0] = toWorld(380, 0), [f1] = toWorld(470, 0);
            const g = ctx.createLinearGradient(f0, 0, f1, 0);
            g.addColorStop(0, rgba(C.bg, fade));
            g.addColorStop(1, rgba(C.bg, 0));
            ctx.fillStyle = g;
            ctx.fillRect(-900, -900, f1 + 900, 1800);
        }
        pipe(px, q => {
            if (sAcq > 0) drawTraces(dt, sAcq, q);
            if (sDec > 0) drawDecoder(ph, sDec, q);
            if (sLoop > 0 || sDec > .6) drawOutput(ph, Math.max(sLoop, ramp(stage, 2.6, 3)), q);
            if (sLoop > 0) drawApp(t, dt, sLoop, q);
        });

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // draw in pipeline coordinates; q is the size of one screen pixel there
    function pipe(px, fn) {
        const { k, ox, oy, wx, wy } = PIPE;
        ctx.save();
        ctx.translate(wx - ox * k, wy - oy * k);
        ctx.scale(k, k);
        fn(px / k);
        ctx.restore();
    }

    /* ---------- backdrop ---------- */
    function drawBackdrop() {
        const g = ctx.createRadialGradient(W * .68, H * .45, 0, W * .68, H * .45, Math.max(W, H) * .7);
        g.addColorStop(0, C.glow);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = C.grid;
        ctx.lineWidth = 1;
        const step = 48, off = (stage * 30) % step;
        ctx.beginPath();
        for (let x = -off; x < W; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
        for (let y = 0; y < H; y += step) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
        ctx.stroke();
    }

    /* ---------- brain ---------- */
    let yaw = 1.2, pitch = .14, sway = 0;
    const LX = -.38, LY = .58, LZ = .72;                        // key light: upper left, towards the viewer
    const LEVELS = 16, bucket = Array.from({ length: 4 * LEVELS }, () => []), sbucket = Array.from({ length: 10 }, () => []);
    function drawBrain(t, dt, cam, intent, sHead, px) {
        sway += dt;
        const lock = ramp(stage, .15, .9);
        let yFree = 1.2 + Math.sin(sway * .35) * .22, pFree = .14 + Math.sin(sway * .23) * .05;
        if (pointer.in && stage < .6) {
            yFree += (pointer.x / W - .6) * .6;
            pFree += (pointer.y / H - .5) * .25;
        }
        const k = dt ? Math.min(1, dt * 4) : 1;
        yaw += (lerp(yFree, Math.PI / 2, lock) - yaw) * k;
        pitch += (lerp(pFree, .02, lock) - pitch) * k;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch);
        const R = S * (1 + .007 * Math.sin(sway * 1.25));       // a barely-there breathing

        const P = brain.P;
        for (const p of P) {
            const x1 = p.x * cy + p.z * sy, z1 = -p.x * sy + p.z * cy;
            const y2 = p.y * cx - z1 * sx, z2 = p.y * sx + z1 * cx;
            const f = 2.8 / (2.8 - z2);
            p.wx = x1 * R * f; p.wy = -y2 * R * f;
            // turn the surface normal with the brain and light it
            const nx1 = p.nx * cy + p.nz * sy, nz1 = -p.nx * sy + p.nz * cy;
            const ny2 = p.ny * cx - nz1 * sx, nz2 = p.ny * sx + nz1 * cx;
            p.vz = nz2;
            p.lit = Math.max(0, nx1 * LX + ny2 * LY + nz2 * LZ);
        }

        // spontaneous activity, attention engagement and pointer-evoked firing
        const rate = (stage < 1 ? 30 : 16) * dt;
        for (let n = 0; n < rate; n++) brain.chain(t, (Math.random() * P.length) | 0);
        if (intent > .2) for (let n = 0; n < 40 * dt * intent; n++) brain.chain(t, brain.attn[(Math.random() * brain.attn.length) | 0], true);
        if (pointer.in && stage < 1.2 && Math.random() < 30 * dt) {
            const wx = (pointer.x - cam.ox) / cam.sc, wy = (pointer.y - cam.oy) / cam.sc;
            let best = -1, bd = 1e9;
            for (let i = 0; i < P.length; i += 3) {
                if (P[i].vz < 0) continue;
                const d = (P[i].wx - wx) ** 2 + (P[i].wy - wy) ** 2;
                if (d < bd) { bd = d; best = i; }
            }
            if (best >= 0 && bd < (180 * px) ** 2) brain.chain(t, best, true);
        }

        const add = C.additive;
        const dim = lerp(1, .8, sHead) * (add ? 1 : 1.15);

        // soft light the cortex sits in
        const halo = ctx.createRadialGradient(0, -12, S * .2, 0, -12, S * 1.3);
        halo.addColorStop(0, rgba(C.neural, (add ? .09 : .06) * (1 - sHead * .5)));
        halo.addColorStop(1, rgba(C.neural, 0));
        ctx.fillStyle = halo;
        ctx.fillRect(-S * 1.4, -S * 1.4, S * 2.8, S * 2.8);

        // cortex: shaded by the key light, with a rim light, gyri brighter than sulci;
        // the far side shows through faintly. Points are bucketed by colour and alpha to batch the draws.
        const waveAge = t - waveT, wOn = waveAge < 1.4;
        const wWx = (waveX - cam.ox) / cam.sc, wWy = (waveY - cam.oy) / cam.sc;
        for (const b of bucket) b.length = 0;
        for (let i = 0; i < P.length; i++) {
            const p = P[i];
            const front = p.vz > 0 ? 1 : .3, rim = 1 - Math.abs(p.vz);
            let a = (.1 + .6 * p.lit + .4 * rim * rim) * (.3 + .7 * p.g) * front;
            if (p.attn) a += intent * .75 * front;
            if (wOn) {
                const dd = Math.hypot(p.wx - wWx, p.wy - wWy);
                a += Math.exp(-(((dd - waveAge * 260) / 26) ** 2)) * .9 * (1 - waveAge / 1.4);
            }
            let col = p.cb ? 2 : (p.lit > .42 ? 0 : 1);
            if (p.attn && intent > .15) col = 3;
            const lv = Math.min(LEVELS - 1, (a * dim * LEVELS) | 0);
            if (lv > 0) bucket[col * LEVELS + lv].push(i);
        }
        const COLS = [C.neural, C.neural2, C.decode, C.action];
        if (add) ctx.globalCompositeOperation = 'lighter';

        // sulcal lines, lit like the surface they cut into
        const SG = brain.seg, SL = 10;
        for (const b of sbucket) b.length = 0;
        for (let i = 0; i < SG.length; i += 2) {
            const p = SG[i], q = SG[i + 1];
            const nx1 = p[3] * cy + p[5] * sy, nz1 = -p[3] * sy + p[5] * cy;
            const ny2 = p[4] * cx - nz1 * sx, nz2 = p[4] * sx + nz1 * cx;
            const lit = Math.max(0, nx1 * LX + ny2 * LY + nz2 * LZ);
            const a = (nz2 > 0 ? .1 + .5 * lit + .25 * (1 - nz2) : .05) * dim;
            const lv = Math.min(SL - 1, (a * SL) | 0);
            if (lv > 0) sbucket[lv].push(i);
        }
        const proj = (p, o) => {
            const x1 = p[0] * cy + p[2] * sy, z1 = -p[0] * sy + p[2] * cy;
            const y2 = p[1] * cx - z1 * sx, z2 = p[1] * sx + z1 * cx;
            const f = R * 2.8 / (2.8 - z2);
            o[0] = x1 * f; o[1] = -y2 * f;
        };
        const A = [0, 0], B = [0, 0];
        ctx.lineWidth = .9 * px; ctx.lineCap = 'round';
        for (let lv = 1; lv < SL; lv++) {
            const list = sbucket[lv];
            if (!list.length) continue;
            ctx.strokeStyle = rgba(C.neural2, (lv + .5) / SL);
            ctx.beginPath();
            for (const i of list) { proj(SG[i], A); proj(SG[i + 1], B); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); }
            ctx.stroke();
        }
        for (let b = 0; b < bucket.length; b++) {
            const list = bucket[b];
            if (!list.length) continue;
            ctx.fillStyle = rgba(COLS[(b / LEVELS) | 0], ((b % LEVELS) + .5) / LEVELS);
            ctx.beginPath();
            for (const i of list) {
                const p = P[i];
                const r = (.85 + p.lit * 1.1 + p.g * .45) * (p.vz > 0 ? 1.2 : .8) * px;
                ctx.rect(p.wx - r / 2, p.wy - r / 2, r, r);
            }
            ctx.fill();
        }

        // frontoparietal attention network: long-range links that light up together
        if (intent > .03) {
            ctx.lineWidth = 1.2 * px;
            for (const [i, j] of brain.links) {
                const a = P[i], b = P[j];
                const vis = (a.vz > 0 ? 1 : .35) * (b.vz > 0 ? 1 : .35);
                const mx = (a.wx + b.wx) / 2, my = (a.wy + b.wy) / 2 - 28;
                ctx.strokeStyle = rgba(C.action, .55 * intent * vis);
                ctx.beginPath(); ctx.moveTo(a.wx, a.wy); ctx.quadraticCurveTo(mx, my, b.wx, b.wy); ctx.stroke();
            }
        }

        // action potentials travelling along the folds: a fading trail, a soft halo and a bright head
        ctx.lineCap = 'round';
        ctx.lineWidth = 1.15 * px;
        for (let i = brain.chains.length - 1; i >= 0; i--) {
            const ch = brain.chains[i], age = (t - ch.t) / ch.life;
            if (age >= 1) { brain.chains.splice(i, 1); continue; }
            const env = (age < .15 ? age / .15 : 1 - (age - .15) / .85) * (P[ch.path[0]].vz > 0 ? 1 : .35);
            const pos = age * (ch.path.length - 1);
            const kk = Math.floor(pos), f = pos - kk;
            const col = ch.hot ? C.action : C.neural;
            const a = P[ch.path[kk]], b = P[ch.path[Math.min(kk + 1, ch.path.length - 1)]];
            const hx = lerp(a.wx, b.wx, f), hy = lerp(a.wy, b.wy, f);
            let qx = hx, qy = hy;
            for (let j = kk, s = 0; j >= Math.max(0, kk - 5); j--, s++) {
                const q = P[ch.path[j]];
                ctx.strokeStyle = rgba(col, .65 * env * (1 - s / 6));
                ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(q.wx, q.wy); ctx.stroke();
                qx = q.wx; qy = q.wy;
            }
            ctx.fillStyle = rgba(col, .16 * env);
            ctx.beginPath(); ctx.arc(hx, hy, 5 * px, 0, 6.283); ctx.fill();
            ctx.fillStyle = rgba(ch.hot ? C.action : C.spark, .95 * env);
            ctx.beginPath(); ctx.arc(hx, hy, 1.5 * px, 0, 6.283); ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';
    }

    /* ---------- head ---------- */
    function drawHead(s, px) {
        const pts = head.pts, n = Math.floor(pts.length * s);
        if (n < 2) return;
        ctx.save();
        ctx.globalAlpha = .6 * ramp(s, .6, 1);
        const g = ctx.createLinearGradient(-190, -150, 220, 260);
        g.addColorStop(0, rgba(C.neural, .1));
        g.addColorStop(1, rgba(C.neural, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = rgba(C.ink, .7);
        ctx.lineWidth = 1.6 * px;
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.shadowColor = rgba(C.neural, .6); ctx.shadowBlur = C.additive ? 8 : 0;
        ctx.beginPath();
        for (let i = 0; i < n; i++) i ? ctx.lineTo(pts[i][0], pts[i][1]) : ctx.moveTo(pts[i][0], pts[i][1]);
        ctx.stroke();
        ctx.shadowBlur = 0;
        const fa = ramp(s, .75, 1);
        if (fa > 0) {
            ctx.strokeStyle = rgba(C.ink, .55 * fa);
            ctx.lineWidth = 1.3 * px;
            ctx.beginPath(); ctx.moveTo(156, 44); ctx.quadraticCurveTo(168, 38, 178, 46); ctx.stroke();
            ctx.beginPath(); ctx.ellipse(-18, 52, 12, 22, -.15, -1.9, 1.9); ctx.stroke();
        }
    }

    function electrodePos(i) {
        const a = (200 + i * (140 / (ELECTRODES.length - 1))) * Math.PI / 180;
        return [Math.cos(a) * 178, 5 + Math.sin(a) * 140];
    }

    function drawElectrodes(ph, s, loopOn, px) {
        ctx.strokeStyle = rgba(C.neural, .35 * s);
        ctx.lineWidth = 3 * px;
        ctx.beginPath();
        for (let a = 196; a <= 344; a += 4) {
            const r = a * Math.PI / 180, x = Math.cos(r) * 178, y = 5 + Math.sin(r) * 140;
            a === 196 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        const pulse = loopOn * Math.exp(-(((ph - .14) / .06) ** 2));
        ELECTRODES.forEach((name, i) => {
            const k = ramp(s, i / ELECTRODES.length * .6, i / ELECTRODES.length * .6 + .4);
            if (k <= 0) return;
            const [x, y] = electrodePos(i);
            const hot = HOT.has(i);
            const glow = hot ? pulse : 0;
            const col = glow > .2 ? C.action : C.neural;
            ctx.fillStyle = C.panel;
            ctx.globalAlpha = k;
            ctx.strokeStyle = rgba(col, 1);
            ctx.lineWidth = 2 * px;
            ctx.shadowColor = rgba(col, .9); ctx.shadowBlur = 10 + glow * 20;
            const er = clamp(7, 3 * px, 7 * px) * (1 + glow * .4);
            ctx.beginPath(); ctx.arc(x, y, er, 0, 6.283); ctx.fill(); ctx.stroke();
            ctx.shadowBlur = 0;
            ctx.fillStyle = rgba(col, 1);
            ctx.beginPath(); ctx.arc(x, y, er * .37, 0, 6.283); ctx.fill();
            ctx.globalAlpha = 1;
            const la = k * (1 - ramp(stage, 1.6, 2.2));
            if (la > 0) label(name, x, y - 14 * px, 'center', la, px, 10);
        });
    }

    /* ---------- cables, amplifier, traces ---------- */
    const G = [70, -205];
    function cablePath(i) {
        const [x, y] = electrodePos(i);
        return [[x, y], [x * .6 + G[0] * .4, y - 40], [G[0], G[1] + 10], G, [230, -175], toWorld(AMP.x - AMP.w / 2 - 30, AMP.y - 10), toWorld(AMP.x - AMP.w / 2, AMP.y)];
    }
    function bez(a, b, c, d, t) {
        const u = 1 - t;
        return [u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
        u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1]];
    }
    function cablePoint(i, k) {
        const P = cablePath(i);
        return k < .5 ? bez(P[0], P[1], P[2], P[3], k * 2) : bez(P[3], P[4], P[5], P[6], (k - .5) * 2);
    }
    function drawCables(ph, s, px) {
        ctx.lineWidth = 1.1 * px;
        for (let i = 0; i < ELECTRODES.length; i++) {
            const P = cablePath(i);
            ctx.strokeStyle = rgba(C.muted, .4 * s);
            ctx.beginPath();
            ctx.moveTo(P[0][0], P[0][1]);
            ctx.bezierCurveTo(P[1][0], P[1][1], P[2][0], P[2][1], P[3][0], P[3][1]);
            ctx.bezierCurveTo(P[4][0], P[4][1], P[5][0], P[5][1], P[6][0], P[6][1]);
            ctx.stroke();
        }
        if (ph > .12 && ph < .4) {
            const k = (ph - .12) / .28;
            for (const i of HOT) {
                const p = cablePoint(i, k);
                ctx.fillStyle = rgba(C.action, s * (1 - k * .3));
                ctx.shadowColor = rgba(C.action, 1); ctx.shadowBlur = 10;
                ctx.beginPath(); ctx.arc(p[0], p[1], 2.8 * px, 0, 6.283); ctx.fill();
                ctx.shadowBlur = 0;
            }
        }
    }

    function panel(x, y, w, h, r, stroke, s, px) {
        ctx.globalAlpha = s;
        roundRect(x, y, w, h, r);
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, C.panel); g.addColorStop(1, C.panel2);
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = rgba(stroke, .55); ctx.lineWidth = 1.2 * px; ctx.stroke();
        ctx.globalAlpha = 1;
    }

    function drawAmp(t, s, px) {
        const { x, y, w, h } = AMP;
        panel(x - w / 2, y - h / 2, w, h, 10, C.neural, s, px);
        ctx.globalAlpha = s;
        for (let i = 0; i < 8; i++) {
            const on = Math.sin(t * 9 + i * 1.3) > .2;
            ctx.fillStyle = rgba(on ? C.neural : C.muted, on ? .9 : .25);
            ctx.beginPath(); ctx.arc(x - w / 2 + 22 + i * 11.5, y + h / 2 - 14, 2.4, 0, 6.283); ctx.fill();
        }
        ctx.globalAlpha = 1;
        label('EEG AMPLIFIER', x, y - 12, 'center', s, px, 10, C.ink);
        label('24-bit · 250 Hz', x, y + 4, 'center', s * .8, px, 9);
    }

    function drawTraces(dt, s, px) {
        sig.step(dt);
        const { x0, x1, y0, y1 } = TRACE;
        const n = ELECTRODES.length, lane = (y1 - y0) / (n - 1);
        const reveal = lerp(x0, x1, s);
        ctx.save();
        ctx.beginPath(); ctx.rect(x0 - 4, y0 - 30, reveal - x0 + 8, y1 - y0 + 60); ctx.clip();
        ctx.lineWidth = 1.1 * px;
        for (let c = 0; c < n; c++) {
            const yc = y0 + c * lane, buf = sig.buf[c];
            const hot = HOT.has(c);
            const g = ctx.createLinearGradient(x0, 0, x1, 0);
            g.addColorStop(0, rgba(hot ? C.action : C.neural, .95));
            g.addColorStop(1, rgba(hot ? C.action : C.neural, .15));
            ctx.strokeStyle = g;
            ctx.beginPath();
            for (let j = 0; j < sig.N; j++) {
                const v = buf[(sig.head - 1 - j + sig.N) % sig.N];
                const xx = x0 + (j / (sig.N - 1)) * (x1 - x0), yy = yc - v * lane * .38;
                j ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
            }
            ctx.stroke();
        }
        ctx.restore();
        label('RAW EEG  (µV)', x0, y0 - 22, 'left', s, px, 9.5);
        ELECTRODES.forEach((e, c) => label(e, x0 - 6, y0 + c * lane + 3, 'right', s * .7, px, 8.5));
    }

    /* ---------- decoder ---------- */
    function nnNode(l, i) {
        const L = NN[l], span = 118;
        return [L.x, -40 - span / 2 + (i + .5) * span / L.n];
    }
    function drawDecoder(ph, s, px) {
        ctx.strokeStyle = rgba(C.neural, .4 * s); ctx.lineWidth = 1.2 * px;
        ctx.setLineDash([4 * px, 4 * px]);
        ctx.beginPath(); ctx.moveTo(TRACE.x1 + 6, -40); ctx.lineTo(FILTER.x - FILTER.w / 2, -40); ctx.stroke();
        ctx.setLineDash([]);
        panel(FILTER.x - FILTER.w / 2, FILTER.y - FILTER.h / 2, FILTER.w, FILTER.h, 9, C.decode, s, px);
        // band-power features: theta rises and alpha falls with attention
        const bands = [['θ', .35 + .55 * attShown], ['α', .85 - .55 * attShown], ['β', .45 + .08 * Math.sin(ph * 6.283)]];
        ctx.globalAlpha = s;
        bands.forEach(([, v], i) => {
            const bx = FILTER.x - 18 + i * 14, bh = 28 * clamp(v, .08, 1);
            ctx.fillStyle = rgba(i === 0 ? C.action : C.decode, .85);
            roundRect(bx - 4.5, FILTER.y + 9 - bh, 9, bh, 2); ctx.fill();
        });
        ctx.globalAlpha = 1;
        bands.forEach(([n], i) => label(n, FILTER.x - 18 + i * 14, FILTER.y + 19, 'center', s * .9, px, 8.5));
        label('FEATURE', FILTER.x, FILTER.y - FILTER.h / 2 - 22, 'center', s, px, 9);
        label('EXTRACTION', FILTER.x, FILTER.y - FILTER.h / 2 - 10, 'center', s, px, 9);
        label('band power', FILTER.x, FILTER.y + FILTER.h / 2 + 14, 'center', s * .8, px, 8.5);

        const act = l => Math.exp(-(((ph - (.46 + l * .06)) / .045) ** 2));
        for (let l = 0; l < NN.length; l++) {
            if (l > 0) {
                for (let i = 0; i < NN[l - 1].n; i++) for (let j = 0; j < NN[l].n; j++) {
                    const a = nnNode(l - 1, i), b = nnNode(l, j);
                    const e = act(l) * ((i + j + l) % 3 === 0 ? 1 : .4);
                    ctx.strokeStyle = rgba(e > .3 ? C.action : C.decode, (.12 + e * .7) * s);
                    ctx.lineWidth = (.8 + e * 1.2) * px;
                    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
                }
            } else {
                for (let j = 0; j < NN[0].n; j++) {
                    const b = nnNode(0, j);
                    ctx.strokeStyle = rgba(C.decode, .18 * s); ctx.lineWidth = .8 * px;
                    ctx.beginPath(); ctx.moveTo(FILTER.x + FILTER.w / 2, FILTER.y); ctx.lineTo(b[0], b[1]); ctx.stroke();
                }
            }
        }
        for (let l = 0; l < NN.length; l++) {
            const e = act(l);
            const col = e > .3 ? C.action : C.decode;
            for (let i = 0; i < NN[l].n; i++) {
                const [x, y] = nnNode(l, i);
                ctx.globalAlpha = s;
                ctx.fillStyle = C.panel;
                ctx.strokeStyle = rgba(col, 1);
                ctx.lineWidth = 1.5 * px;
                ctx.shadowColor = rgba(col, .9); ctx.shadowBlur = 6 + e * 16;
                ctx.beginPath(); ctx.arc(x, y, 6 * px + 1.5, 0, 6.283); ctx.fill(); ctx.stroke();
                ctx.shadowBlur = 0;
                ctx.globalAlpha = 1;
            }
        }
        label('DEEP-LEARNING DECODER', NN[1].x, -40 - 78, 'center', s, px, 9.5, C.ink);
        label('CNN-LSTM → attention index', NN[1].x, -40 + 80, 'center', s * .8, px, 9);
    }

    function drawOutput(ph, s, px) {
        const { x, y, w, h } = OUT;
        const pop = Math.exp(-(((ph - .62) / .05) ** 2));
        ctx.strokeStyle = rgba(C.action, .45 * s); ctx.lineWidth = 1.2 * px;
        ctx.setLineDash([4 * px, 4 * px]);
        ctx.beginPath(); ctx.moveTo(NN[2].x + 10, -40); ctx.lineTo(x - w / 2, y); ctx.stroke();
        if (stage > 3.2) { ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(APP.x - APP.w / 2, APP.y); ctx.stroke(); }
        ctx.setLineDash([]);
        ctx.globalAlpha = s;
        roundRect(x - w / 2, y - h / 2, w, h, h / 2);
        ctx.fillStyle = rgba(C.action, C.additive ? .12 : .1); ctx.fill();
        ctx.shadowColor = rgba(C.action, .9); ctx.shadowBlur = 8 + pop * 24;
        ctx.strokeStyle = rgba(C.action, .9); ctx.lineWidth = (1.4 + pop) * px; ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
        // the readout always fits its pill, however far the camera is zoomed out
        const fs = Math.min(clamp(13, 8.5 * px, 12.5 * px), (w - 18) / (shownCmd.length * .62));
        ctx.font = `700 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = 'center'; ctx.fillStyle = rgba(C.action, s);
        ctx.fillText(shownCmd, x, y + fs * .35);
        label(`ATTENTION INDEX · ${att.toFixed(2)}`, x, y - h / 2 - 10, 'center', s, px, 9);
    }

    /* ---------- cognitive training: a neurofeedback tree that grows with sustained focus ---------- */
    function drawApp(t, dt, s, px) {
        const { x, y, w, h } = APP;
        panel(x - w / 2, y - h / 2, w, h, 12, C.neural, s, px);
        ctx.globalAlpha = s;
        ctx.fillStyle = rgba(C.muted, .35);
        roundRect(x - 8, y + h / 2, 16, 18, 2); ctx.fill();
        roundRect(x - 40, y + h / 2 + 18, 80, 5, 2.5); ctx.fill();
        ctx.fillStyle = rgba(C.neural, .8);
        [0, 1, 2].forEach(i => { ctx.beginPath(); ctx.arc(x - w / 2 + 14 + i * 9, y - h / 2 + 12, 2.4, 0, 6.283); ctx.fill(); });
        ctx.globalAlpha = 1;
        label('NEUROFEEDBACK TRAINING', x + 18, y - h / 2 + 15, 'center', s * .9, px, 8.5);

        const k = dt ? Math.min(1, dt * 1.2) : 1;
        growth += (growthT - growth) * k;
        attShown += (att - attShown) * (dt ? Math.min(1, dt * 3) : 1);
        const focused = shownCmd === 'FOCUSED';
        const bloom = t > selectT ? Math.exp(-(((t - selectT) / .6) ** 2)) : 0;

        // the tree
        const gy = y + h / 2 - 26, LV = 6, grow = growth * LV, sway = Math.sin(t * 1.2) * .035;
        ctx.save();
        roundRect(x - w / 2 + 6, y - h / 2 + 24, w - 12, h - 30, 8); ctx.clip();
        ctx.globalAlpha = s;
        ctx.strokeStyle = rgba(C.muted, .45); ctx.lineWidth = 1 * px;
        ctx.beginPath(); ctx.moveTo(x - w / 2 + 18, gy); ctx.lineTo(x + w / 2 - 18, gy); ctx.stroke();
        ctx.lineCap = 'round';
        const leaves = [];
        (function branch(bx, by, ang, len, d) {
            const kd = clamp(grow - d);
            if (kd <= 0) return;
            const ex = bx + Math.sin(ang) * len * kd, ey = by - Math.cos(ang) * len * kd;
            ctx.strokeStyle = rgba(C.ink, .6);
            ctx.lineWidth = Math.max(.8 * px, (LV - d) * .5);
            ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ex, ey); ctx.stroke();
            if (kd < 1 || d === LV - 1) { if (d >= 2) leaves.push([ex, ey]); return; }
            branch(ex, ey, ang - .44 + sway * (d + 1), len * .74, d + 1);
            branch(ex, ey, ang + .4 + sway * (d + 1), len * .74, d + 1);
        })(x, gy, 0, 27, 0);
        const lc = focused ? C.action : C.neural2;
        const la = (.3 + .7 * attShown) * s;
        leaves.forEach(([lx, ly], i) => {
            const r = (1.6 + attShown * 1.4 + bloom * (focused ? 1.4 : 0)) * (.8 + .4 * Math.sin(i * 2.3 + t * 2));
            ctx.fillStyle = rgba(lc, la * .18);
            ctx.beginPath(); ctx.arc(lx, ly, r * 2.4, 0, 6.283); ctx.fill();
            ctx.fillStyle = rgba(lc, la);
            ctx.beginPath(); ctx.arc(lx, ly, r, 0, 6.283); ctx.fill();
        });
        ctx.restore();

        // attention meter
        const mx = x - w / 2 + 16, mw = w - 32, my = y + h / 2 - 13;
        ctx.globalAlpha = s;
        roundRect(mx, my - 3, mw, 6, 3); ctx.fillStyle = rgba(C.muted, .22); ctx.fill();
        roundRect(mx, my - 3, Math.max(6, mw * attShown), 6, 3); ctx.fillStyle = rgba(focused ? C.action : C.neural, .9); ctx.fill();
        ctx.strokeStyle = rgba(C.ink, .5); ctx.lineWidth = 1 * px;          // reward threshold
        ctx.beginPath(); ctx.moveTo(mx + mw * .7, my - 6); ctx.lineTo(mx + mw * .7, my + 6); ctx.stroke();
        ctx.globalAlpha = 1;
        label(shownCmd === 'READY' ? 'calibrating…' : focused ? 'Focused · the tree grows' : 'Drifting · refocus cue',
            x, y + h / 2 + 38, 'center', s * .85, px, 9);
    }

    /* ---------- feedback arc ---------- */
    function drawFeedback(t, ph, s, px) {
        // the loop closes underneath the pipeline: out of the application, down and round to the eye
        const { cx, cy, rx, ry, a0, a1 } = FEEDBACK;
        const at = u => { const a = lerp(a0, a1, u); return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; };
        ctx.strokeStyle = rgba(C.neural2, .4 * s);
        ctx.lineWidth = 1.4 * px;
        ctx.setLineDash([6 * px, 6 * px]);
        ctx.lineDashOffset = -t * 30;
        ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, a0, a1); ctx.stroke();
        ctx.setLineDash([]);
        // arrowhead into the eye
        const [ex, ey] = at(1), [qx, qy] = at(.985), ang = Math.atan2(ey - qy, ex - qx), al = 9 * px;
        ctx.strokeStyle = rgba(C.neural2, .7 * s);
        ctx.beginPath();
        ctx.moveTo(ex - al * Math.cos(ang - .5), ey - al * Math.sin(ang - .5)); ctx.lineTo(ex, ey);
        ctx.lineTo(ex - al * Math.cos(ang + .5), ey - al * Math.sin(ang + .5));
        ctx.stroke();
        if (ph > .72) {
            const k = (ph - .72) / .28;
            for (let j = 0; j < 3; j++) {
                const [x, y] = at(clamp(k - j * .05));
                ctx.fillStyle = rgba(C.neural2, s * (1 - j * .3));
                ctx.shadowColor = rgba(C.neural2, 1); ctx.shadowBlur = 12;
                ctx.beginPath(); ctx.arc(x, y, (3.2 - j * .7) * px, 0, 6.283); ctx.fill();
                ctx.shadowBlur = 0;
            }
        }
        if (px > 2.4) {
            // zoomed far out (phones, finale): keep the loop's caption at a readable screen size
            ctx.textAlign = 'center';
            ctx.font = `600 ${11 * px}px "JetBrains Mono", ui-monospace, monospace`;
            ctx.fillStyle = rgba(C.neural2, s);
            ctx.fillText('NEUROFEEDBACK', cx, cy + ry + 18 * px);
            ctx.font = `500 ${10 * px}px "JetBrains Mono", ui-monospace, monospace`;
            ctx.fillStyle = rgba(C.muted, s * .8);
            ctx.fillText('closed loop', cx, cy + ry + 33 * px);
            return;
        }
        label('NEUROFEEDBACK', cx, cy + ry + 22, 'center', s, px, 10, C.neural2);
        label('closed loop', cx, cy + ry + 38, 'center', s * .8, px, 9);
    }

    /* ---------- helpers ---------- */
    function label(text, x, y, align, a, px, size = 10, col = C.muted, weight = 500) {
        if (a <= .01) return;
        if (px > 2.4 && size < 13) return;                       // zoomed far out (phones): keep only key labels
        const fs = clamp(size, 8.5 * px, 12.5 * px);
        ctx.font = `${weight} ${fs}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.textAlign = align;
        ctx.fillStyle = rgba(col, a);
        ctx.fillText(text, x, y);
    }
    function roundRect(x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }

    resize();
    stage = stageTarget;
    start();
}

/* ---------- generators ---------- */
function makeBrain() {
    const rnd = mulberry32(7);
    // Isotropic band-limited noise (a sum of random plane waves). Its zero set winds across the
    // surface like cortical sulci; away from it lie the gyri.
    const waves = [];
    for (let k = 0; k < 20; k++) {
        const u = rnd() * 2 - 1, th = rnd() * 6.283, s = Math.sqrt(1 - u * u), f = 11 + rnd() * 4;
        waves.push([s * Math.cos(th) * f, u * f, s * Math.sin(th) * f, rnd() * 6.283]);
    }
    const norm = Math.sqrt(2 / waves.length);
    const fold = (x, y, z) => { let v = 0; for (const w of waves) v += Math.sin(w[0] * x + w[1] * y + w[2] * z + w[3]); return v * norm; };
    const unit = () => { const u = rnd() * 2 - 1, th = rnd() * 6.283, s = Math.sqrt(1 - u * u); return [s * Math.cos(th), u, s * Math.sin(th)]; };
    const unitN = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

    const P = [];
    const AX = .68, AY = .6, AZ = .95;                     // +z frontal, -z occipital, +y superior
    // unit-sphere direction → point on the cerebrum (with its surface normal), or null on the midline
    function place(ux, uy, uz, r) {
        let x = ux * AX * r, y = uy * AY * r, z = uz * AZ * r;
        const [nx, ny, nz] = unitN(x / (AX * AX), y / (AY * AY), z / (AZ * AZ));
        // flatten the base, lower the frontal pole, let the temporal lobe hang, tuck the occipital base
        if (y < -.28) y = -.28 + (y + .28) * .45;
        if (z > .3) y -= (z - .3) * .25;
        const tw = smooth(clamp((z + .5) / .15)) * (1 - smooth(clamp((z - .3) / .15)));
        y -= .14 * Math.min(1, Math.abs(x) / .6) * tw * smooth(clamp((-.02 - y) / .14));
        if (z < -.55 && y < -.1) y = -.1 + (y + .1) * .5;
        x += Math.sign(x || 1) * .05;                       // longitudinal fissure between the hemispheres
        return Math.abs(x) < .07 ? null : [x, y, z, nx, ny, nz];
    }
    const sylvian = uz => -.06 - .34 * uz, centralZ = uy => .2 - .24 * uy;
    for (let n = 0; n < 11000 && P.length < 7000; n++) {
        const [ux, uy, uz] = unit();
        // landmark grooves: the lateral (Sylvian) fissure and the central sulcus
        const sy = sylvian(uz);
        const lateral = Math.abs(ux) > .42 && uz > -.5 && uz < .6 ? clamp(1 - Math.abs(uy - sy) / .07) : 0;
        const zc = centralZ(uy);
        const central = uy > sy + .04 ? clamp(1 - Math.abs(uz - zc) / .035) : 0;
        const g = clamp((Math.abs(fold(ux, uy, uz)) - .15) / .8) * (1 - Math.max(lateral, central)); // 0 sulcus … 1 gyral crown
        if (rnd() > .12 + .88 * Math.sqrt(g)) continue;    // grooves stay sparse, so the folds read
        const q = place(ux, uy, uz, .965 + .05 * g);
        if (!q) continue;
        const [x, y, z, nx, ny, nz] = q;
        // frontoparietal attention network: dorsolateral prefrontal and superior parietal cortex
        const region = uz > .5 && uy > -.05 ? 1 : uz < -.18 && uz > -.62 && uy > .42 ? 2 : 0;
        P.push({ x, y, z, nx, ny, nz, g, attn: region > 0, region });
    }
    // Sulci as lines: marching squares over (longitude, height) on the zero set of the fold field,
    // plus the lateral fissure and the central sulcus. Stored as segment endpoints with normals.
    const seg = [];
    const NT = 300, NU = 160;
    const dir = (i, j) => { const th = i / NT * 6.283, u = -1 + 2 * j / NU, s = Math.sqrt(Math.max(0, 1 - u * u)); return [s * Math.cos(th), u, s * Math.sin(th)]; };
    const fields = [
        (x, y, z) => fold(x, y, z),
        (x, y, z) => (Math.abs(x) > .45 && z > -.5 && z < .6 ? y - sylvian(z) : NaN),
        (x, y, z) => (y > sylvian(z) + .04 ? z - centralZ(y) : NaN),
    ];
    for (const F of fields) {
        const V = [];
        for (let i = 0; i <= NT; i++) { V.push([]); for (let j = 0; j <= NU; j++) V[i].push(F(...dir(i, j))); }
        const cross = (i0, j0, i1, j1) => {
            const a = V[i0][j0], b = V[i1][j1];
            if (!(a * b < 0)) return null;
            const k = a / (a - b);
            return [i0 + (i1 - i0) * k, j0 + (j1 - j0) * k];
        };
        for (let i = 0; i < NT; i++) for (let j = 1; j < NU - 1; j++) {
            const e = [cross(i, j, i + 1, j), cross(i + 1, j, i + 1, j + 1), cross(i, j + 1, i + 1, j + 1), cross(i, j, i, j + 1)].filter(Boolean);
            for (let m = 0; m + 1 < e.length; m += 2) {
                const ends = e.slice(m, m + 2).map(([ti, uj]) => {
                    const th = ti / NT * 6.283, u = -1 + 2 * uj / NU, s = Math.sqrt(Math.max(0, 1 - u * u));
                    return place(s * Math.cos(th), u, s * Math.sin(th), .955);
                });
                if (ends[0] && ends[1]) seg.push(ends[0], ends[1]);
            }
        }
    }

    // cerebellum: finely striped folia
    for (let n = 0, c = 0; n < 1500 && c < 950; n++) {
        const [ux, uy, uz] = unit();
        const folia = Math.sin(uy * 26 + uz * 4);
        if (folia < -.3 && rnd() < .85) continue;
        const [nx, ny, nz] = unitN(ux / .42, uy / .17, uz / .25);
        P.push({ x: ux * .42 + Math.sign(ux) * .02, y: -.42 + uy * .17, z: -.6 + uz * .25, nx, ny, nz, g: .45 + .55 * (folia + 1) / 2, cb: true });
        c++;
    }
    // brainstem
    for (let n = 0; n < 150; n++) {
        const a = rnd() * 6.283, h = rnd();
        P.push({ x: Math.cos(a) * .09, y: -.45 - h * .5, z: -.25 + Math.sin(a) * .09 - h * .1, nx: Math.cos(a), ny: 0, nz: Math.sin(a), g: .6, cb: true });
    }
    P.forEach(p => { p.wx = 0; p.wy = 0; p.vz = 1; p.lit = .5; });

    // neighbours within a small radius (spatial hash), for the firing chains
    const R = .075, R2 = R * R, grid = new Map();
    const cell = (x, y, z) => `${Math.floor(x / R)},${Math.floor(y / R)},${Math.floor(z / R)}`;
    P.forEach((p, i) => { const k = cell(p.x, p.y, p.z); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(i); });
    const nb = P.map((p, i) => {
        const near = [], gx = Math.floor(p.x / R), gy = Math.floor(p.y / R), gz = Math.floor(p.z / R);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
            const c = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
            if (c) for (const j of c) {
                const q = P[j], d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2;
                if (j !== i && d < R2 && d > .0003) near.push(j);
            }
        }
        return near;
    });
    const attn = P.map((p, i) => (p.attn ? i : -1)).filter(i => i >= 0);
    // long-range links between the two nodes of the network, within each hemisphere
    const links = [];
    const fr = attn.filter(i => P[i].region === 1 && P[i].g > .5), pa = attn.filter(i => P[i].region === 2 && P[i].g > .5);
    for (let n = 0; n < 400 && links.length < 10; n++) {
        const i = fr[(rnd() * fr.length) | 0], j = pa[(rnd() * pa.length) | 0];
        if (i !== undefined && j !== undefined && Math.sign(P[i].x) === Math.sign(P[j].x)) links.push([i, j]);
    }
    const chains = [];
    // a chain keeps roughly to one direction and prefers gyral crowns, so it reads as a travelling impulse
    function chain(t, start, hot = false) {
        if (chains.length > 220 || start === undefined) return;
        const path = [start];
        let cur = start, dx = 0, dy = 0, dz = 0;
        const len = 6 + ((Math.random() * 8) | 0);
        for (let k = 0; k < len; k++) {
            const opts = nb[cur];
            if (!opts.length) break;
            const p = P[cur];
            let best = -1, bs = -1e9;
            for (let m = 0; m < 4; m++) {
                const j = opts[(Math.random() * opts.length) | 0];
                if (j === path[path.length - 2]) continue;
                const q = P[j], ex = q.x - p.x, ey = q.y - p.y, ez = q.z - p.z, el = Math.hypot(ex, ey, ez);
                const s = (k ? (ex * dx + ey * dy + ez * dz) / el : 0) + q.g * .6 + Math.random() * .3;
                if (s > bs) { bs = s; best = j; }
            }
            if (best < 0) break;
            const q = P[best], el = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
            dx = (q.x - p.x) / el; dy = (q.y - p.y) / el; dz = (q.z - p.z) / el;
            cur = best; path.push(cur);
        }
        if (path.length > 3) chains.push({ path, t, life: .55 + Math.random() * .5, hot });
    }
    return { P, chain, chains, attn, links, seg };
}

/* ================================================================== */
/*  Head profile (faces right), as a smooth polyline                   */
/* ================================================================== */
function makeHead() {
    const ctrl = [[-55, 250], [-88, 170], [-160, 112], [-188, 30], [-178, -52], [-132, -112], [-50, -142], [40, -142],
    [122, -112], [172, -56], [190, 4], [188, 34], [180, 52], [212, 96], [190, 112], [197, 127], [188, 139], [194, 151],
    [183, 170], [172, 197], [134, 212], [92, 210], [84, 262]];
    const pts = [];
    for (let i = 0; i < ctrl.length - 1; i++) {
        const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
        for (let k = 0; k < 10; k++) {
            const t = k / 10, t2 = t * t, t3 = t2 * t;
            pts.push([0, 1].map(d => .5 * ((2 * p1[d]) + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3)));
        }
    }
    pts.push(ctrl[ctrl.length - 1]);
    return { pts };
}

/* ================================================================== */
/*  EEG signal generator (ring buffers)                                */
/* ================================================================== */
function makeSignals() {
    const n = ELECTRODES.length, N = 150, SPS = 110;
    const buf = Array.from({ length: n }, () => new Float32Array(N));
    const rnd = mulberry32(3);
    // per channel: a 1/f (pink) background, an alpha rhythm that waxes and wanes, a little beta
    const POST = [1, .85, .8, .5, .4, .35, .3, .3];             // alpha is strongest over posterior sites
    const THETA = [0, 0, .15, .35, .85, 1, .45, .2];            // frontal-midline theta with focused attention
    const ADROP = [.55, .7, .8, .35, .2, .1, .1, .1];           // attention suppresses posterior alpha
    const FRONT = [0, 0, 0, 0, .12, .35, .7, 1];                // how far eye blinks reach back
    const ch = POST.map(post => ({
        b: [0, 0, 0], ph: rnd() * 6.283, bph: rnd() * 6.283, tph: rnd() * 6.283, f: 9.4 + rnd() * 1.6, amp: .5, ampT: .5, post,
    }));
    let head = 0, acc = 0, ts = 0, nextBlink = 1.2;
    const events = [], blinks = [];
    const api = {
        buf, N, get head() { return head; }, lastEvent: -1,
        event(cycle, k = 1) { events.push({ t: ts + .05, k }); api.lastEvent = cycle; if (events.length > 4) events.shift(); },
        step(dt) {
            acc += dt * SPS;
            while (acc >= 1) {
                acc -= 1; ts += 1 / SPS;
                if (ts > nextBlink) { blinks.push(ts); nextBlink = ts + 2.5 + Math.random() * 4; if (blinks.length > 3) blinks.shift(); }
                for (let c = 0; c < n; c++) {
                    const s = ch[c], b = s.b, w = Math.random() * 2 - 1;
                    b[0] = .99765 * b[0] + w * .099046; b[1] = .963 * b[1] + w * .2965164; b[2] = .57 * b[2] + w * 1.0526913;
                    const pink = (b[0] + b[1] + b[2] + w * .1848) * .16;
                    if (Math.random() < .01) s.ampT = .15 + Math.random() * .85;
                    s.amp += (s.ampT - s.amp) * .012;
                    s.ph += 6.283 * s.f / SPS * (1 + (Math.random() - .5) * .08);
                    s.bph += 6.283 * 21 / SPS;
                    s.tph += 6.283 * 6 / SPS;
                    // sustained attention: frontal-midline theta rises while posterior alpha is suppressed
                    let alpha = 1, theta = 0;
                    for (const e of events) {
                        const d = ts - e.t;
                        if (d > 0 && d < 1.8) {
                            const env = e.k * Math.exp(-(((d - .6) / .35) ** 2));
                            alpha *= 1 - ADROP[c] * env;
                            theta += THETA[c] * env;
                        }
                    }
                    let v = pink + s.amp * s.post * .8 * alpha * Math.sin(s.ph) + .12 * Math.sin(s.bph + .4 * Math.sin(ts * 3 + c))
                        + theta * .95 * Math.sin(s.tph + .3 * Math.sin(ts * 1.7));
                    // eye blinks: a large, slow frontal deflection
                    for (const bt of blinks) {
                        const d = ts - bt;
                        if (d > -.1 && d < .5) v += FRONT[c] * 2.2 * Math.exp(-(((d - .12) / .085) ** 2));
                    }
                    buf[c][head] = v;
                }
                head = (head + 1) % N;
            }
        },
    };
    for (let i = 0; i < 200; i++) api.step(1 / 60);
    return api;
}

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
