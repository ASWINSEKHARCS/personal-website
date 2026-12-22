// Interactive multi-channel "EEG" background for the hero section.
// Moving the cursor near a trace evokes a local burst of activity;
// clicking sends an evoked-response ripple across all channels.

const CHANNELS = ['Fp1', 'Fp2', 'F3', 'F4', 'C3', 'Cz', 'C4', 'P3', 'P4', 'O1', 'O2'];

export function startHeroTraces(hero) {
    const canvas = document.createElement('canvas');
    canvas.className = 'hero-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    hero.prepend(canvas);
    const ctx = canvas.getContext('2d');

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0, H = 0, dpr = 1;
    let mouse = { x: -9999, y: -9999, active: 0 };
    let ripples = [];
    let running = false, visible = true, raf = 0;
    let color = '15, 118, 110';

    // Per-channel random phases and band weights so channels look distinct.
    const rnd = mulberry32(7);
    const chans = CHANNELS.map(() => ({
        ph: [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28, rnd() * 6.28, rnd() * 6.28],
        alpha: .6 + rnd() * .7,
        beta: .2 + rnd() * .35,
        theta: .3 + rnd() * .5,
    }));

    function readColor() {
        const v = getComputedStyle(document.documentElement).getPropertyValue('--trace').trim();
        if (v) color = v;
    }

    function resize() {
        const r = hero.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        W = r.width; H = r.height;
        canvas.width = W * dpr; canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (!running) draw(performance.now());
    }

    function draw(now) {
        const t = now / 1000;
        ctx.clearRect(0, 0, W, H);
        const n = CHANNELS.length;
        const top = H * .08, span = H * .84;
        const gap = span / n;
        const amp = Math.min(gap * .32, 14);
        const step = W > 900 ? 3 : 4;
        mouse.active += ((mouse.x > -999 ? 1 : 0) - mouse.active) * .08;

        ripples = ripples.filter(r => t - r.t0 < 2.4);

        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.lineWidth = 1.1;
        ctx.lineJoin = 'round';

        for (let i = 0; i < n; i++) {
            const c = chans[i];
            const y0 = top + gap * (i + .5);
            const dyMouse = (y0 - mouse.y) / (gap * 1.6);
            const nearY = Math.exp(-dyMouse * dyMouse) * mouse.active;

            ctx.beginPath();
            for (let x = 0; x <= W + step; x += step) {
                const tt = t * 1.25 - x / 160; // scroll right → left
                let v =
                    c.theta * Math.sin(tt * 6.28 * .55 + c.ph[0]) +
                    c.alpha * Math.sin(tt * 6.28 * 1.6 + c.ph[1]) * (.65 + .35 * Math.sin(tt * .9 + c.ph[2])) +
                    c.beta * Math.sin(tt * 6.28 * 3.7 + c.ph[3]) +
                    .18 * Math.sin(tt * 6.28 * 7.3 + c.ph[4] + i);

                // cursor-evoked burst
                if (nearY > .01) {
                    const dx = (x - mouse.x) / 140;
                    const g = Math.exp(-dx * dx) * nearY;
                    v += g * 1.9 * Math.sin(tt * 6.28 * 5.2 + i);
                }
                // click ripples (evoked potential travelling outward)
                for (const r of ripples) {
                    const age = t - r.t0;
                    const d = Math.hypot(x - r.x, (y0 - r.y) * 1.4);
                    const front = age * 520;
                    const k = (d - front) / 38;
                    if (k > -3 && k < 3) {
                        v += Math.exp(-k * k) * Math.sin(k * 2.6) * 2.4 * (1 - age / 2.4);
                    }
                }
                const y = y0 + v * amp * .55;
                x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
            }
            const a = .16 + nearY * .32;
            ctx.strokeStyle = `rgba(${color}, ${a})`;
            ctx.stroke();

            ctx.fillStyle = `rgba(${color}, ${.35 + nearY * .4})`;
            ctx.fillText(CHANNELS[i], W - 16, y0 - 6);
        }
    }

    function loop(now) {
        draw(now);
        raf = requestAnimationFrame(loop);
    }

    function start() {
        if (running || reduced || !visible || document.hidden) return;
        running = true;
        raf = requestAnimationFrame(loop);
    }

    function stop() {
        running = false;
        cancelAnimationFrame(raf);
    }

    hero.addEventListener('pointermove', e => {
        const r = hero.getBoundingClientRect();
        mouse.x = e.clientX - r.left;
        mouse.y = e.clientY - r.top;
    });
    hero.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
    hero.addEventListener('pointerdown', e => {
        if (e.target.closest('a, button')) return;
        const r = hero.getBoundingClientRect();
        ripples.push({ x: e.clientX - r.left, y: e.clientY - r.top, t0: performance.now() / 1000 });
        if (ripples.length > 4) ripples.shift();
    });

    new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        visible ? start() : stop();
    }).observe(hero);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    new ResizeObserver(resize).observe(hero);
    new MutationObserver(() => { readColor(); if (!running) draw(performance.now()); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColor(); if (!running) draw(performance.now()); });

    readColor();
    resize();
    start();
}

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
