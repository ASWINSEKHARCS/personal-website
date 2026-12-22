// Page-wide BCI backdrop.
// A fixed canvas behind the whole site that evolves as you scroll through
// the main sections:
//   hero          → stage 0  interactive brain with neuronal firing
//   about         → stage 1  brain settles into a head; EEG cap appears
//   research      → stage 2  signal acquisition: cables → amplifier → EEG
//   publications  → stage 3  decoding: filter → neural network → command
//   software ...  → stage 4  closed loop: a BCI application responds and
//                            feedback returns to the user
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
const ELECTRODES = ['O1', 'P3', 'CP3', 'C3', 'FC3', 'F3', 'AF3', 'Fp1'];
const VIEWS = [
    { x: 0, y: 10, w: 290, h: 245 },
    { x: 10, y: 45, w: 470, h: 480 },
    { x: 300, y: 10, w: 900, h: 540 },
    { x: 770, y: -40, w: 660, h: 400 },
    { x: 560, y: -20, w: 1600, h: 600 },
];
const AMP = { x: 378, y: -40, w: 124, h: 76 };
const TRACE = { x0: 476, x1: 660, y0: -100, y1: 20 };
const FILTER = { x: 700, y: -40, w: 64, h: 52 };
const NN = [{ x: 790, n: 6 }, { x: 845, n: 5 }, { x: 900, n: 3 }];
const OUT = { x: 990, y: -40, w: 118, h: 44 };
const APP = { x: 1180, y: -40, w: 200, h: 136 };
const APPS = ['Speller', 'Cursor', 'Smart home', 'Neurofeedback'];
const COMMANDS = [['RIGHT', 1], ['DOWN', 3], ['SELECT', 3], ['LEFT', 2], ['UP', 0], ['SELECT', 0]];
const FEEDBACK = [[1100, -120], [660, -400], [228, -8]];      // quadratic curve: start, control, end (eye)

export function startBackdrop({ canvas, hero, anchors }) {
    const visual = hero.querySelector('.hero-visual');
    const ctx = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = 0, H = 0, dpr = 1, mobile = false;
    let stage = 0, stageTarget = 0, heroOut = 0;
    let pointer = { x: -1, y: -1, in: false };
    let lastT = performance.now() / 1000;
    let cycleStart = lastT, cmdIdx = -1, shownCmd = 'READY', conf = .93;
    let cursor = 0, cursorX = 0, cursorY = 0, selectT = -9, selected = null;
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
        const a = VIEWS[i], b = VIEWS[i + 1];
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
        if (t - cycleStart > T) { cycleStart = t; conf = .88 + Math.random() * .1; }
        const ph = (t - cycleStart) / T;
        const intent = loopOn * Math.exp(-(((ph - .08) / .07) ** 2));
        if (loopOn > .5 && ph > .12 && sig.lastEvent < cycleStart) sig.event(cycleStart);
        // the decoder "decides" ~60% into each cycle
        if (ph > .6 && cmdIdx !== Math.floor(cycleStart * 1000)) {
            cmdIdx = Math.floor(cycleStart * 1000);
            const [c, target] = COMMANDS[(COMMANDS.findIndex(x => x[0] === shownCmd && x[1] === cursor) + 1) % COMMANDS.length];
            shownCmd = c; cursor = target;
            if (c === 'SELECT') { selectT = t; selected = APPS[target]; }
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
        if (sAcq > 0) drawAmp(t, sAcq, px);
        const fade = .85 * ramp(stage, 2.2, 2.8) * (1 - ramp(stage, 3.2, 3.8));
        if (fade > 0) {
            const g = ctx.createLinearGradient(380, 0, 470, 0);
            g.addColorStop(0, rgba(C.bg, fade));
            g.addColorStop(1, rgba(C.bg, 0));
            ctx.fillStyle = g;
            ctx.fillRect(-900, -900, 1370, 1800);
        }
        if (sAcq > 0) drawTraces(dt, sAcq, px);
        if (sDec > 0) drawDecoder(ph, sDec, px);
        if (sLoop > 0 || sDec > .6) drawOutput(ph, Math.max(sLoop, ramp(stage, 2.6, 3)), px);
        if (sLoop > 0) drawApp(t, dt, sLoop, px);

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

        const P = brain.P;
        for (const p of P) {
            const x1 = p.x * cy + p.z * sy, z1 = -p.x * sy + p.z * cy;
            const y2 = p.y * cx - z1 * sx, z2 = p.y * sx + z1 * cx;
            const f = 2.8 / (2.8 - z2);
            p.wx = x1 * S * f; p.wy = -y2 * S * f; p.d = (z2 + 1) / 2;
        }

        const rate = (stage < 1 ? 26 : 14) * dt;
        for (let n = 0; n < rate; n++) brain.chain(t, (Math.random() * P.length) | 0);
        if (intent > .2) for (let n = 0; n < 40 * dt * intent; n++) brain.chain(t, brain.motor[(Math.random() * brain.motor.length) | 0], true);
        if (pointer.in && stage < 1.2 && Math.random() < 30 * dt) {
            const wx = (pointer.x - cam.ox) / cam.sc, wy = (pointer.y - cam.oy) / cam.sc;
            let best = -1, bd = 1e9;
            for (let i = 0; i < P.length; i += 3) {
                const d = (P[i].wx - wx) ** 2 + (P[i].wy - wy) ** 2;
                if (d < bd) { bd = d; best = i; }
            }
            if (best >= 0 && bd < (180 * px) ** 2) brain.chain(t, best, true);
        }

        const dim = lerp(1, .8, sHead) * (C.additive ? 1 : 1.1);
        const waveAge = t - waveT;
        const wWx = (waveX - cam.ox) / cam.sc, wWy = (waveY - cam.oy) / cam.sc;
        if (C.additive) ctx.globalCompositeOperation = 'lighter';
        for (const p of P) {
            let a = (.3 + p.d * .5) * (p.ridge > 0 ? 1 + p.ridge * .6 : 1 + p.ridge * .45);
            if (p.motor) a += intent * .9;
            if (waveAge < 1.4) {
                const dd = Math.hypot(p.wx - wWx, p.wy - wWy);
                a += Math.exp(-(((dd - waveAge * 260) / 26) ** 2)) * .9;
            }
            const col = p.motor && intent > .15 ? C.action : (p.cb ? C.decode : (p.d > .55 ? C.neural : C.neural2));
            const r = (1 + p.d * 1.4 + Math.max(0, p.ridge) * .5) * px * 1.15;
            ctx.fillStyle = rgba(col, Math.min(1, a * dim));
            ctx.fillRect(p.wx - r / 2, p.wy - r / 2, r, r);
        }
        ctx.lineCap = 'round';
        for (let i = brain.chains.length - 1; i >= 0; i--) {
            const ch = brain.chains[i], age = (t - ch.t) / ch.life;
            if (age >= 1) { brain.chains.splice(i, 1); continue; }
            const pos = age * (ch.path.length - 1);
            const kk = Math.floor(pos), f = pos - kk;
            const col = ch.hot ? C.action : C.neural;
            const j0 = Math.max(0, kk - 3);
            ctx.strokeStyle = rgba(col, .6 * (1 - age));
            ctx.lineWidth = 1.1 * px;
            ctx.beginPath();
            for (let j = j0; j <= kk; j++) {
                const p = P[ch.path[j]];
                j === j0 ? ctx.moveTo(p.wx, p.wy) : ctx.lineTo(p.wx, p.wy);
            }
            const a = P[ch.path[kk]], b = P[ch.path[Math.min(kk + 1, ch.path.length - 1)]];
            const hx = lerp(a.wx, b.wx, f), hy = lerp(a.wy, b.wy, f);
            ctx.lineTo(hx, hy);
            ctx.stroke();
            ctx.fillStyle = rgba(C.spark, .95 * (1 - age));
            ctx.beginPath(); ctx.arc(hx, hy, 1.7 * px, 0, 6.283); ctx.fill();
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
            const hot = name === 'C3' || name === 'CP3' || name === 'FC3';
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
        return [[x, y], [x * .6 + G[0] * .4, y - 40], [G[0], G[1] + 10], G, [230, -175], [AMP.x - AMP.w / 2 - 30, AMP.y - 10], [AMP.x - AMP.w / 2, AMP.y]];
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
            for (let i = 2; i < 5; i++) {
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
            const hot = c >= 2 && c <= 4;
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
        ctx.globalAlpha = s;
        ctx.strokeStyle = rgba(C.decode, .95); ctx.lineWidth = 1.2 * px; ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
            const xx = FILTER.x - 22 + i * 1.1, yy = FILTER.y - 2 - Math.sin(i * .5) * 8 * Math.exp(-(((i - 20) / 11) ** 2));
            i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
        label('8–30 Hz', FILTER.x, FILTER.y + 18, 'center', s, px, 8.5);
        label('BAND-PASS', FILTER.x, FILTER.y - FILTER.h / 2 - 10, 'center', s, px, 9);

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
        label('features → LSTM → intent', NN[1].x, -40 + 80, 'center', s * .8, px, 9);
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
        label(shownCmd, x, y + 4.5, 'center', s, px, 13, C.action, 700);
        label(`CONTROL SIGNAL · ${Math.round(conf * 100)}%`, x, y - h / 2 - 10, 'center', s, px, 9);
    }

    /* ---------- generic BCI application (screen with four apps) ---------- */
    function tileRect(i) {
        const { x, y, w, h } = APP;
        const pad = 12, gap = 8, tw = (w - pad * 2 - gap) / 2, th = (h - pad * 2 - gap - 16) / 2;
        const cx = i % 2, cy = (i / 2) | 0;
        return [x - w / 2 + pad + cx * (tw + gap), y - h / 2 + pad + 16 + cy * (th + gap), tw, th];
    }
    function drawApp(t, dt, s, px) {
        const { x, y, w, h } = APP;
        // monitor
        panel(x - w / 2, y - h / 2, w, h, 12, C.neural, s, px);
        ctx.globalAlpha = s;
        ctx.fillStyle = rgba(C.muted, .35);
        roundRect(x - 8, y + h / 2, 16, 18, 2); ctx.fill();
        roundRect(x - 40, y + h / 2 + 18, 80, 5, 2.5); ctx.fill();
        // title bar
        ctx.fillStyle = rgba(C.neural, .8);
        [0, 1, 2].forEach(i => { ctx.beginPath(); ctx.arc(x - w / 2 + 14 + i * 9, y - h / 2 + 12, 2.4, 0, 6.283); ctx.fill(); });
        ctx.globalAlpha = 1;
        label('BCI APPLICATION', x + 18, y - h / 2 + 15, 'center', s * .9, px, 8.5);
        // selector glides to the decoded tile
        const [tx, ty, tw, th] = tileRect(cursor);
        const k = dt ? Math.min(1, dt * 8) : 1;
        cursorX += (tx - cursorX) * k; cursorY += (ty - cursorY) * k;
        const flash = t > selectT ? Math.exp(-(((t - selectT) / .35) ** 2)) : 0;
        APPS.forEach((name, i) => {
            const [rx, ry, rw, rh] = tileRect(i);
            ctx.globalAlpha = s;
            roundRect(rx, ry, rw, rh, 7);
            ctx.fillStyle = rgba(i === cursor && flash > .05 ? C.action : C.neural, i === cursor ? .08 + flash * .35 : .05);
            ctx.fill();
            ctx.globalAlpha = 1;
            appIcon(i, rx + rw / 2, ry + rh / 2 - 6, s, px);
            label(name, rx + rw / 2, ry + rh - 6, 'center', s * .9, px, 8);
        });
        ctx.globalAlpha = s;
        roundRect(cursorX - 2, cursorY - 2, tw + 4, th + 4, 9);
        ctx.strokeStyle = rgba(C.action, 1); ctx.lineWidth = 2 * px;
        ctx.shadowColor = rgba(C.action, .9); ctx.shadowBlur = 10 + flash * 16;
        ctx.stroke(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
        label(selected && t - selectT < 2.6 ? `Opened: ${selected}` : 'awaiting intent…', x, y + h / 2 + 38, 'center', s * .85, px, 9);
    }
    function appIcon(i, cx, cy, s, px) {
        ctx.globalAlpha = s;
        ctx.strokeStyle = rgba(C.ink, .8); ctx.fillStyle = rgba(C.ink, .8);
        ctx.lineWidth = 1.6 * px; ctx.lineJoin = ctx.lineCap = 'round';
        ctx.beginPath();
        if (i === 0) {                       // speller: speech bubble
            roundRect(cx - 10, cy - 8, 20, 13, 4); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(cx - 4, cy + 5); ctx.lineTo(cx - 7, cy + 9); ctx.lineTo(cx, cy + 5); ctx.stroke();
        } else if (i === 1) {                // cursor arrow
            ctx.moveTo(cx - 6, cy - 9); ctx.lineTo(cx - 6, cy + 7); ctx.lineTo(cx - 1, cy + 3); ctx.lineTo(cx + 3, cy + 10);
            ctx.lineTo(cx + 6, cy + 8); ctx.lineTo(cx + 2, cy + 1); ctx.lineTo(cx + 7, cy + 1); ctx.closePath(); ctx.stroke();
        } else if (i === 2) {                // smart home
            ctx.moveTo(cx - 10, cy); ctx.lineTo(cx, cy - 9); ctx.lineTo(cx + 10, cy);
            ctx.moveTo(cx - 7, cy - 2); ctx.lineTo(cx - 7, cy + 8); ctx.lineTo(cx + 7, cy + 8); ctx.lineTo(cx + 7, cy - 2); ctx.stroke();
        } else {                             // neurofeedback: wave
            for (let k = 0; k <= 20; k++) { const xx = cx - 10 + k, yy = cy - Math.sin(k * .6) * 6; k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
            ctx.stroke();
        }
        ctx.globalAlpha = 1;
    }

    /* ---------- feedback arc ---------- */
    function drawFeedback(t, ph, s, px) {
        const [a, c, b] = FEEDBACK;
        ctx.strokeStyle = rgba(C.neural2, .4 * s);
        ctx.lineWidth = 1.4 * px;
        ctx.setLineDash([6 * px, 6 * px]);
        ctx.lineDashOffset = t * 30;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]); ctx.stroke();
        ctx.setLineDash([]);
        if (ph > .72) {
            const k = (ph - .72) / .28;
            for (let j = 0; j < 3; j++) {
                const u = clamp(k - j * .06);
                const x = (1 - u) ** 2 * a[0] + 2 * (1 - u) * u * c[0] + u * u * b[0];
                const y = (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * c[1] + u * u * b[1];
                ctx.fillStyle = rgba(C.neural2, s * (1 - j * .3));
                ctx.shadowColor = rgba(C.neural2, 1); ctx.shadowBlur = 12;
                ctx.beginPath(); ctx.arc(x, y, (3.2 - j * .7) * px, 0, 6.283); ctx.fill();
                ctx.shadowBlur = 0;
            }
        }
        const mid = [.25 * a[0] + .5 * c[0] + .25 * b[0], .25 * a[1] + .5 * c[1] + .25 * b[1]];
        label('VISUAL FEEDBACK', mid[0], mid[1] - 14, 'center', s, px, 10, C.neural2);
        label('closed loop', mid[0], mid[1] + 8, 'center', s * .8, px, 9);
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

    const [tx0, ty0] = tileRect(0); cursorX = tx0; cursorY = ty0;
    resize();
    stage = stageTarget;
    start();
}

/* ---------- generators ---------- */
function makeBrain() {
    const rnd = mulberry32(5);
    const P = [];
    for (let n = 0; n < 3600; n++) {
        const u = rnd() * 2 - 1, th = rnd() * 6.283, s = Math.sqrt(1 - u * u);
        let x = s * Math.cos(th), y = u, z = s * Math.sin(th);
        const ridge = Math.sin(11 * th + 3 * u) * Math.sin(9 * u + 2 * th);
        const fold = 1 + .06 * ridge;
        const depth = rnd() < .9 ? 1 : .6 + rnd() * .35;
        x *= .68 * fold * depth; y *= .6 * fold * depth; z *= .95 * fold * depth;
        if (y < -.28) y = -.28 + (y + .28) * .45;
        if (z > .3) y -= (z - .3) * .25;
        if (z > -.4 && z < .35 && y < -.05) y -= .14 * Math.min(1, Math.abs(x) / .6);
        if (z < -.55 && y < -.1) y = -.1 + (y + .1) * .5;
        x += Math.sign(x || 1) * .05;
        if (Math.abs(x) < .07) continue;
        P.push({ x, y, z, ridge, motor: z > 0 && z < .3 && y > .05 });
    }
    for (let n = 0; n < 380; n++) {
        const u = rnd() * 2 - 1, th = rnd() * 6.283, s = Math.sqrt(1 - u * u);
        P.push({ x: s * Math.cos(th) * .42, y: -.42 + u * .16, z: -.62 + s * Math.sin(th) * .24, cb: true });
    }
    for (let n = 0; n < 60; n++) {
        const a = rnd() * 6.283, h = rnd();
        P.push({ x: Math.cos(a) * .09, y: -.45 - h * .5, z: -.25 + Math.sin(a) * .09 - h * .1, cb: true });
    }
    P.forEach(p => { p.wx = 0; p.wy = 0; p.d = .5; p.ridge = p.ridge || 0; });

    const nb = P.map((p, i) => {
        const near = [];
        for (let j = 0; j < P.length && near.length < 6; j++) {
            if (j === i) continue;
            const q = P[j];
            if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 < .02) near.push(j);
        }
        return near;
    });
    const motor = P.map((p, i) => (p.motor ? i : -1)).filter(i => i >= 0);
    const chains = [];
    function chain(t, start, hot = false) {
        if (chains.length > 160 || start === undefined) return;
        const path = [start];
        let cur = start;
        for (let k = 0; k < 6; k++) {
            const opts = nb[cur];
            if (!opts.length) break;
            cur = opts[(Math.random() * opts.length) | 0];
            path.push(cur);
        }
        if (path.length > 2) chains.push({ path, t, life: .45 + Math.random() * .35, hot });
    }
    return { P, chain, chains, motor };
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
    const ph = Array.from({ length: n }, () => [rnd() * 6, rnd() * 6, rnd() * 6]);
    const noise = new Float32Array(n);
    let head = 0, acc = 0, ts = 0;
    const events = [];
    const api = {
        buf, N, get head() { return head; }, lastEvent: -1,
        event(cycle) { events.push(ts + .05); api.lastEvent = cycle; if (events.length > 4) events.shift(); },
        step(dt) {
            acc += dt * SPS;
            while (acc >= 1) {
                acc -= 1; ts += 1 / SPS;
                for (let c = 0; c < n; c++) {
                    const hot = c >= 2 && c <= 4;
                    let v = .55 * Math.sin(ph[c][0] + 6.283 * 10 * ts) * (.6 + .4 * Math.sin(ts * 1.4 + c))
                        + .3 * Math.sin(ph[c][1] + 6.283 * 4 * ts) + .18 * Math.sin(ph[c][2] + 6.283 * 21 * ts);
                    noise[c] = noise[c] * .8 + (Math.random() - .5) * .45;
                    v += noise[c] * .5;
                    for (const e of events) {
                        const d = ts - e;
                        if (d > 0 && d < .9) v += (hot ? 1.5 : .35) * Math.exp(-(((d - .35) / .16) ** 2)) * Math.sin(6.283 * 18 * d);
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
