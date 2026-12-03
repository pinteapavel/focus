// Clockus — Share your week: the week of focus as an image (the "Weekly share card" board).
// (1) "Share week" in the Stats tab, for the current week so far. (2) On the first visit of a new week, a small glass
// card "Your week is ready", once a week, for the last full week (Mon – Sun). (3) The share window: a live preview,
// Format (Story 1080×1920 / Square 1080×1080), Style (Big number / Focus map), Streak, Change vs last week, My name
// (off by default), and Download image, Copy image, Share… (only where the device can share files).
// The card is drawn on a canvas in the browser with the same numbers as Stats (totalsByDay, sessions, the 1h streak),
// the accent colour (the shade Stats uses, --cal-acc) and Sora. Nothing is uploaded. Kept on this device only: the
// last format and style ('shareCard') and the week the "ready" card was shown for ('weekCard').
// Loaded as a classic script (shared global scope), after stats.js, focus-log.js, appearance.js, timer-alerts.js, profile.js.

const SW_FONT = "Sora, 'Helvetica Neue', Arial, sans-serif";
const SW_TEXT = '#f2f2f2';
const SW_MUTED = '#7d7d7d';
const SW_SOFT = '#a8a8a8';
const SW_BG = '#050507';
const SW_EMPTY = '#1a1a1f';          // a map day with no focus
const SW_FLAME_C = '#f2a65a';
const SW_DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const SW_DAY3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SW_MAP_COLS = 18;              // weeks on the Focus map card, the week shown is the last column
const SW_LEVELS = [0, 0.3, 0.6, 0.9, 1];   // map shades: from the empty colour to the accent
const swFlame = new Path2D('M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z');
const swHands = new Path2D('M12 7v5l3 2');

const swPrefs = Object.assign({ format: 'story', style: 'big' }, store.get('shareCard', {}));
if (!['story', 'square'].includes(swPrefs.format)) swPrefs.format = 'story';
if (!['big', 'map'].includes(swPrefs.style)) swPrefs.style = 'big';
const swOpts = { streak: true, change: true, name: false };
let swWhich = 'current';             // 'current' (this week so far) or 'last' (the last full week)
let swInfo = null;

// ---------- The numbers (the same as the Stats tab) ----------
function isoWeek(d) {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y) / 86400000 + 1) / 7);
}

function swData(which) {
    const totals = totalsByDay();
    const ms = (d) => totals[dayKey(d)] || 0;
    const offset = (dateAgo(0).getDay() + 6) % 7;            // days since this Monday
    const mon = offset + (which === 'last' ? 7 : 0);          // that week's Monday, in days ago
    const days = [];
    for (let i = 0; i < 7; i++) {
        const ago = mon - i;
        const d = dateAgo(ago);
        days.push({ d, v: ago >= 0 ? ms(d) : 0, future: ago < 0 });
    }
    const total = days.reduce((a, x) => a + x.v, 0);
    // Compared with the same days of the week before (all seven for a full week)
    const n = which === 'last' ? 7 : offset + 1;
    let prev = 0;
    for (let i = 0; i < n; i++) prev += ms(dateAgo(mon + 7 - i));
    const start = dateAgo(mon);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const count = sessions.filter((s) => s.s >= start.getTime() && s.s < end.getTime()).length;
    let best = -1;
    days.forEach((x, i) => { if (x.v > 0 && (best < 0 || x.v > days[best].v)) best = i; });
    // The streak as in Stats: days in a row with 1h of focus; today still counts back from yesterday
    const todayCounted = ms(dateAgo(0)) >= HOUR_MS;
    const from = todayCounted ? 0 : 1;
    let streak = 0;
    while (streak < 365 && ms(dateAgo(from + streak)) >= HOUR_MS) streak++;
    const bestStreak = Math.max(Number(store.get('bestStreak', 0)) || 0, streak);
    // The map: one square per day, Monday on top, level = full hours (as in Stats), -1 = still to come
    const map = [];
    for (let c = 0; c < SW_MAP_COLS; c++) {
        for (let r = 0; r < 7; r++) {
            const ago = mon + (SW_MAP_COLS - 1 - c) * 7 - r;
            map.push(ago < 0 ? -1 : Math.min(4, Math.floor(ms(dateAgo(ago)) / HOUR_MS)));
        }
    }
    const a = days[0].d;
    const b = days[6].d;
    const range = a.getMonth() === b.getMonth()
        ? `${a.getDate()} – ${b.getDate()} ${MONTH_NAMES[b.getMonth()]}`
        : `${a.getDate()} ${MONTH_NAMES[a.getMonth()]} – ${b.getDate()} ${MONTH_NAMES[b.getMonth()]}`;
    const diff = total - prev;
    const change = !total && !prev ? ''
        : Math.abs(diff) < 60000 ? 'Same as last week'
        : `${diff > 0 ? '+' : '-'}${fmtDuration(Math.abs(diff))} vs last week`;
    return { which, monday: dayKey(a), days, total, change, count, best, streak, bestStreak, map, range, week: `Week ${isoWeek(a)}` };
}

const swName = () => (typeof user !== 'undefined' && user && typeof displayName === 'function' ? displayName() : '');

// ---------- Drawing (units of the board's preview: 360 × 640 for Story, 400 × 400 for Square) ----------
const swHexA = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${a})`;
const swAccent = () => paletteFor(ui.accent)[3];   // the shade the Stats bars and the map use (--cal-acc)

function swPainter(canvas, W, H, S) {
    const g = canvas.getContext('2d');
    const p = {
        g, W, H, S,
        text(str, x, y, o) {
            const size = o.size;
            const lh = o.lh || size * 1.25;
            g.font = `${o.weight || 300} ${size * S}px ${SW_FONT}`;
            g.fillStyle = o.color || SW_TEXT;
            g.textAlign = o.align || 'left';
            g.textBaseline = 'middle';
            if ('letterSpacing' in g) g.letterSpacing = `${(o.ls || 0) * size * S}px`;
            g.fillText(str, x * S, (y + lh / 2) * S);
            return g.measureText(str).width / S;
        },
        rrect(x, y, w, h, r) {
            r = Math.min(r, w / 2, h / 2);
            g.beginPath();
            g.moveTo((x + r) * S, y * S);
            g.arcTo((x + w) * S, y * S, (x + w) * S, (y + h) * S, r * S);
            g.arcTo((x + w) * S, (y + h) * S, x * S, (y + h) * S, r * S);
            g.arcTo(x * S, (y + h) * S, x * S, y * S, r * S);
            g.arcTo(x * S, y * S, (x + w) * S, y * S, r * S);
            g.closePath();
        },
        // A 24-unit icon (stroked path) drawn at size px
        icon(kind, x, y, size, color) {
            g.save();
            g.translate(x * S, y * S);
            g.scale((size * S) / 24, (size * S) / 24);
            g.strokeStyle = color;
            g.lineWidth = 1.8;
            g.lineCap = 'round';
            g.lineJoin = 'round';
            if (kind === 'clock') {
                g.beginPath();
                g.arc(12, 12, 9, 0, Math.PI * 2);
                g.stroke();
                g.stroke(swHands);
            } else {
                g.stroke(swFlame);
            }
            g.restore();
        },
        line(x1, x2, y, color) {
            g.fillStyle = color;
            g.fillRect(x1 * S, y * S, (x2 - x1) * S, Math.max(1, S));
        }
    };
    return p;
}

function swBackground(p, glow, acc) {
    const { g, W, H, S } = p;
    g.fillStyle = SW_BG;
    g.fillRect(0, 0, W * S, H * S);
    if (!glow) return;
    // radial-gradient(120% 70% at 85% 0%, accent 33%, transparent 60%)
    g.save();
    g.translate(0.85 * W * S, 0);
    g.scale(1.2 * W * S, 0.7 * H * S);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, swHexA(acc, 0.333));
    gr.addColorStop(0.6, swHexA(acc, 0));
    g.fillStyle = gr;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
}

// Blocks spread from top to bottom with equal space between them (justify-content: space-between)
function swStack(p, padT, padB, blocks) {
    const used = blocks.reduce((a, b) => a + b.h, 0);
    const gap = blocks.length > 1 ? (p.H - padT - padB - used) / (blocks.length - 1) : 0;
    let y = padT;
    blocks.forEach((b) => { b.draw(y); y += b.h + gap; });
}

function swHeader(p, x, w, iconSize, fontSize, right) {
    return {
        h: fontSize + 4,
        draw(y) {
            const mid = y + (fontSize + 4) / 2;
            p.icon('clock', x, mid - iconSize / 2, iconSize, SW_TEXT);
            p.text('Clockus', x + iconSize + 7, mid - (fontSize * 1.25) / 2, { size: fontSize, weight: 400, ls: -0.02 });
            p.text(right, x + w, mid - 11 * 1.25 / 2, { size: 11, color: SW_MUTED, align: 'right' });
        }
    };
}

function swBars(p, d, x, o, acc) {
    const maxV = Math.max(1, ...d.days.map((k) => k.v));
    return {
        h: o.maxH + 8 + o.label * 1.25,
        draw(y) {
            d.days.forEach((k, i) => {
                const bx = x + i * (o.w + o.gap);
                const h = k.v > 0 ? Math.max(o.min, Math.round((k.v / maxV) * o.maxH)) : o.min;
                p.rrect(bx, y + o.maxH - h, o.w, h, o.r);
                p.g.fillStyle = i === d.best ? acc : k.future ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.18)';
                p.g.fill();
                p.text(SW_DOW[i], bx + o.w / 2, y + o.maxH + 8, { size: o.label, color: SW_MUTED, align: 'center' });
            });
        }
    };
}

function swMap(p, d, x, acc) {
    return {
        h: 7 * 12 + 6 * 4 + 12 + 12,
        draw(y) {
            const shade = (lvl) => (lvl < 0 ? 'rgba(26, 26, 31, 0.45)' : lvl === 0 ? SW_EMPTY : mixHex(SW_EMPTY, acc, SW_LEVELS[lvl]));
            d.map.forEach((lvl, i) => {
                p.rrect(x + Math.floor(i / 7) * 16, y + (i % 7) * 16, 12, 12, 3);
                p.g.fillStyle = shade(lvl);
                p.g.fill();
            });
            const ly = y + 108 + 12;
            let lx = x + p.text('Less', x, ly, { size: 10, color: SW_MUTED, lh: 12 }) + 6;
            for (let l = 0; l <= 4; l++) {
                p.rrect(lx, ly + 1, 10, 10, 3);
                p.g.fillStyle = shade(l);
                p.g.fill();
                lx += 13;
            }
            p.text('More', lx + 3, ly, { size: 10, color: SW_MUTED, lh: 12 });
        }
    };
}

function swStat(p, x, y, value, label, flame) {
    let vx = x;
    if (flame) {
        p.icon('flame', x, y + 4, 17, SW_FLAME_C);
        vx = x + 22;
    }
    p.text(value, vx, y, { size: 20, weight: 400, ls: -0.02 });
    p.text(label, x, y + 29, { size: 10, color: SW_MUTED, ls: 0.1, lh: 13 });
}

function swDraw(canvas, d) {
    const square = swPrefs.format === 'square';
    const map = swPrefs.style === 'map';
    const W = square ? 400 : 360;
    const H = square ? 400 : 640;
    const S = 1080 / W;
    canvas.width = 1080;
    canvas.height = Math.round(H * S);
    const p = swPainter(canvas, W, H, S);
    const acc = swAccent();
    swBackground(p, !map, acc);
    const name = swOpts.name ? swName() : '';
    const right = (name ? `${name} · ` : '') + (map ? d.week : d.range);
    const change = swOpts.change && d.change;
    const total = fmtDuration(d.total);
    const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;

    if (!square && !map) {
        // A · Big number · Story
        const lines = d.total >= HOUR_MS ? total.split(' ') : [total];
        swStack(p, 34, 34, [
            swHeader(p, 30, 300, 16, 15, right),
            {
                h: 14 + 10 + lines.length * 81.7 + (change ? 10 + 16 : 0),
                draw(y) {
                    p.text('MY WEEK OF FOCUS', 30, y, { size: 11, color: SW_MUTED, ls: 0.14, lh: 14 });
                    lines.forEach((t, i) => p.text(t, 30, y + 24 + i * 81.7, { size: 86, weight: 200, ls: -0.05, lh: 81.7 }));
                    if (change) p.text(change, 30, y + 24 + lines.length * 81.7 + 10, { size: 12.5, color: SW_SOFT, lh: 16 });
                }
            },
            swBars(p, d, 30, { w: 30, gap: 14, maxH: 128, r: 10, min: 6, label: 11 }, acc),
            {
                h: 61,
                draw(y) {
                    p.line(30, 330, y, 'rgba(255, 255, 255, 0.1)');
                    const cols = swOpts.streak ? 3 : 2;
                    const cw = (300 - 10 * (cols - 1)) / cols;
                    swStat(p, 30, y + 19, String(d.count), 'SESSIONS');
                    swStat(p, 30 + cw + 10, y + 19, d.best >= 0 ? SW_DAY3[d.best] : '–', 'BEST DAY');
                    if (swOpts.streak) swStat(p, 30 + 2 * (cw + 10), y + 19, String(d.streak), 'DAY STREAK', true);
                }
            },
            { h: 14, draw(y) { p.text('Focus, without the noise. · clockus.live', 180, y, { size: 11, color: SW_MUTED, align: 'center', ls: 0.04, lh: 14 }); } }
        ]);
    } else if (!square) {
        // B · Focus map · Story
        swStack(p, 34, 34, [
            swHeader(p, 30, 300, 16, 15, right),
            {
                h: 69 + (change ? 6 + 16 : 0),
                draw(y) {
                    p.text(`${total} of focus`, 30, y, { size: 30, weight: 200, ls: -0.03, lh: 34.5 });
                    p.text(d.which === 'last' ? 'last week.' : 'this week.', 30, y + 34.5, { size: 30, weight: 200, ls: -0.03, lh: 34.5, color: SW_MUTED });
                    if (change) p.text(change, 30, y + 75, { size: 12.5, color: SW_SOFT, lh: 16 });
                }
            },
            swMap(p, d, 30, acc),
            {
                h: (swOpts.streak ? 48 + 14 : 0) + 42,
                draw(y) {
                    if (swOpts.streak) {
                        p.rrect(30.5, y + 0.5, 299, 47, 14);
                        p.g.fillStyle = 'rgba(255, 255, 255, 0.03)';
                        p.g.fill();
                        p.g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
                        p.g.lineWidth = S;
                        p.g.stroke();
                        p.icon('flame', 46, y + 15, 18, SW_FLAME_C);
                        p.text(`${d.streak} day streak`, 72, y + 15.9, { size: 13, lh: 16.25 });
                        p.text(`best: ${d.bestStreak}`, 314, y + 17.1, { size: 11, color: SW_MUTED, align: 'right', lh: 13.75 });
                        y += 62;
                    }
                    swStat(p, 30, y, String(d.count), 'SESSIONS');
                    swStat(p, 185, y, d.best >= 0 ? fmtDuration(d.days[d.best].v) : '–', d.best >= 0 ? `BEST DAY · ${SW_DAY3[d.best].toUpperCase()}` : 'BEST DAY');
                }
            },
            { h: 14, draw(y) { p.text('clockus.live', 180, y, { size: 11, color: SW_MUTED, align: 'center', ls: 0.04, lh: 14 }); } }
        ]);
    } else {
        // C · Square: the same numbers, one line at the bottom (with the map instead of the bars for Focus map)
        const bottom = {
            h: 31,
            draw(y) {
                p.line(28, 372, y, 'rgba(255, 255, 255, 0.1)');
                const o = { size: 12, color: '#cfcfcf', lh: 16 };
                p.text(`${d.count} ${d.count === 1 ? 'session' : 'sessions'}`, 28, y + 15, o);
                if (swOpts.streak) {
                    p.g.font = `300 ${12 * S}px ${SW_FONT}`;
                    if ('letterSpacing' in p.g) p.g.letterSpacing = '0px';
                    const w = 15 + 5 + p.g.measureText(days(d.streak)).width / S;
                    p.icon('flame', 200 - w / 2, y + 15.5, 15, SW_FLAME_C);
                    p.text(days(d.streak), 200 - w / 2 + 20, y + 15, o);
                }
                p.text('clockus.live', 372, y + 15, { size: 12, color: SW_MUTED, align: 'right', lh: 16 });
            }
        };
        const blocks = [swHeader(p, 28, 344, 15, 14, right)];
        if (!map) {
            blocks.push({
                h: 13 + 6 + 54 + (change ? 6 + 15 : 0),
                draw(y) {
                    p.text(d.which === 'last' ? 'LAST WEEK' : 'THIS WEEK', 28, y, { size: 10, color: SW_MUTED, ls: 0.14, lh: 13 });
                    p.text(total, 28, y + 19, { size: 54, weight: 200, ls: -0.05, lh: 54 });
                    if (change) p.text(change, 28, y + 79, { size: 12, color: SW_SOFT, lh: 15 });
                }
            }, swBars(p, d, 28, { w: 26, gap: 12, maxH: 88, r: 8, min: 5, label: 10 }, acc));
        } else {
            blocks.push({
                h: 55 + (change ? 6 + 15 : 0),
                draw(y) {
                    p.text(`${total} of focus`, 28, y, { size: 24, weight: 200, ls: -0.03, lh: 27.6 });
                    p.text(d.which === 'last' ? 'last week.' : 'this week.', 28, y + 27.6, { size: 24, weight: 200, ls: -0.03, lh: 27.6, color: SW_MUTED });
                    if (change) p.text(change, 28, y + 61, { size: 12, color: SW_SOFT, lh: 15 });
                }
            }, swMap(p, d, 28, acc));
        }
        blocks.push(bottom);
        swStack(p, 28, 28, blocks);
    }
}

// ---------- The share window ----------
const swModal = $('sw-modal');
const swCanvas = $('sw-canvas');
const swCopyBtn = $('sw-copy');
const swShareBtn = $('sw-share');
let swReturn = null;
let swFontsReady = null;

// Sora at the three weights the card uses, before the first drawing
const swFonts = () => swFontsReady || (swFontsReady = document.fonts
    ? Promise.all(['200', '300', '400'].map((w) => document.fonts.load(`${w} 40px Sora`))).catch(() => {})
    : Promise.resolve());

const swBlob = () => new Promise((resolve) => swCanvas.toBlob(resolve, 'image/png'));
const swFileName = () => `clockus-week-${swInfo.monday}-${swPrefs.format}.png`;

function swPaint() {
    if (!swInfo) return;
    swDraw(swCanvas, swInfo);
    swModal.dataset.format = swPrefs.format;
    document.querySelectorAll('[data-sw-format]').forEach((b) => { const on = b.dataset.swFormat === swPrefs.format; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    document.querySelectorAll('[data-sw-style]').forEach((b) => { const on = b.dataset.swStyle === swPrefs.style; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    swCanvas.setAttribute('aria-label', `Preview: ${fmtDuration(swInfo.total)} of focus, ${swInfo.range}`);
}

async function openShareWeek(which = 'current', from = null) {
    swWhich = which;
    swInfo = swData(which);
    swOpts.streak = true;
    swOpts.change = true;
    swOpts.name = false;
    $('sw-streak').checked = true;
    $('sw-change').checked = true;
    $('sw-name').checked = false;
    $('sw-name-row').hidden = !swName();
    // Copy needs image support in the clipboard; Share only where the device can share files
    swCopyBtn.hidden = !(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write);
    let canShareFiles = false;
    try { canShareFiles = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob()], 'week.png', { type: 'image/png' })] })); } catch {}
    swShareBtn.hidden = !canShareFiles;
    swReturn = from || document.activeElement;
    swModal.hidden = false;
    $('sw-close').focus();
    swPaint();
    await swFonts();
    if (!swModal.hidden) swPaint();
}

function closeShareWeek() {
    if (swModal.hidden) return;
    swModal.hidden = true;
    if (swReturn && swReturn.isConnected) swReturn.focus();
}

document.querySelectorAll('[data-sw-format]').forEach((b) => b.addEventListener('click', () => {
    swPrefs.format = b.dataset.swFormat;
    store.set('shareCard', { format: swPrefs.format, style: swPrefs.style });
    swPaint();
}));
document.querySelectorAll('[data-sw-style]').forEach((b) => b.addEventListener('click', () => {
    swPrefs.style = b.dataset.swStyle;
    store.set('shareCard', { format: swPrefs.format, style: swPrefs.style });
    swPaint();
}));
[['sw-streak', 'streak'], ['sw-change', 'change'], ['sw-name', 'name']].forEach(([id, key]) => {
    $(id).addEventListener('change', () => { swOpts[key] = $(id).checked; swPaint(); });
});

$('sw-close').addEventListener('click', closeShareWeek);
swModal.addEventListener('pointerdown', (e) => { if (e.target === swModal) closeShareWeek(); });
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || swModal.hidden) return;
    e.stopPropagation();
    closeShareWeek();
}, true);

$('sw-download').addEventListener('click', async () => {
    const blob = await swBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = swFileName();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
});

swCopyBtn.addEventListener('click', async () => {
    try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': swBlob() })]);
        showToast({ type: 'success', title: 'Image copied' });
    } catch {
        showToast({ type: 'error', title: 'Could not copy the image', text: 'Use Download image instead.' });
    }
});

swShareBtn.addEventListener('click', async () => {
    const blob = await swBlob();
    if (!blob) return;
    try {
        await navigator.share({ files: [new File([blob], swFileName(), { type: 'image/png' })], title: 'My week of focus' });
    } catch {}   // closed by the person, or refused: nothing to do
});

$('sw-open').addEventListener('click', (e) => openShareWeek('current', e.currentTarget));

// ---------- When a new week starts: "Your week is ready", once a week ----------
const swReady = $('sw-ready');

function closeWeekReady() { swReady.hidden = true; }

function checkWeekReady() {
    const thisMonday = dayKey(dateAgo((dateAgo(0).getDay() + 6) % 7));
    if (store.get('weekCard', null) === thisMonday) return;
    if (window.clockusFirstVisit || document.body.classList.contains('aesthetic')) return;
    const d = swData('last');
    if (d.total < 60000) return;      // nothing to share from last week
    store.set('weekCard', thisMonday);   // shown once; "Later" and "See my week" both wait for next week
    const total = fmtDuration(d.total);
    $('sw-ready-badge').textContent = d.total >= HOUR_MS ? `${Math.floor(d.total / HOUR_MS)}h` : total;
    $('sw-ready-sub').textContent = `${total} of focus, ${d.range}`;
    swReady.hidden = false;
}

$('sw-ready-see').addEventListener('click', (e) => { closeWeekReady(); openShareWeek('last', $('sw-open')); });
$('sw-ready-later').addEventListener('click', closeWeekReady);

setTimeout(checkWeekReady, 1500);
