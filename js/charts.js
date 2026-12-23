// Tiny dependency-free SVG charts. Each returns an SVG string.
var FT = window.FT || (window.FT = {});

FT.chart = {
  esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  nice(v) { const e = Math.pow(10, Math.floor(Math.log10(v || 1))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; },
  // bars (left axis) + lines (right axis). opts: {labels, bars:[{name,values,color}], lines:[{name,values,color,dash}], bands:[{from,to,label,color}], marks:[{at,label}], fmtR}
  combo(o) {
    const W = o.w || 760, H = o.h || 240, L = 46, R = 50, T = 16, B = 28, iw = W - L - R, ih = H - T - B, n = o.labels.length;
    const bmax = FT.chart.nice(Math.max(1, ...o.bars.flatMap((b) => b.values))), lmax = o.lines.length ? FT.chart.nice(Math.max(1e-9, ...o.lines.flatMap((l) => l.values))) : 1;
    const x = (i) => L + (i + 0.5) * (iw / n), yb = (v) => T + ih - (v / bmax) * ih, yl = (v) => T + ih - (v / lmax) * ih;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${FT.chart.esc(o.title || 'chart')}">`;
    (o.bands || []).forEach((b) => (s += `<rect x="${L + b.from * (iw / n)}" y="${T}" width="${(b.to - b.from) * (iw / n)}" height="${ih}" fill="${b.color}" opacity=".12"/><text x="${L + b.from * (iw / n) + 4}" y="${T + 11}" class="cl">${b.label}</text>`));
    for (let k = 0; k <= 4; k++) { const v = (bmax * k) / 4, yy = yb(v); s += `<line x1="${L}" x2="${L + iw}" y1="${yy}" y2="${yy}" class="grid"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end" class="cl">${Math.round(v).toLocaleString()}</text>`; if (o.lines.length) s += `<text x="${L + iw + 6}" y="${yy + 4}" class="cl">${(o.fmtR || ((z) => z.toFixed(2)))((lmax * k) / 4)}</text>`; }
    const bw = (iw / n) * 0.7 / o.bars.length;
    o.bars.forEach((b, bi) => b.values.forEach((v, i) => (s += `<rect x="${x(i) - (iw / n) * 0.35 + bi * bw}" y="${yb(v)}" width="${bw}" height="${Math.max(0, T + ih - yb(v))}" rx="2" fill="${b.color}" opacity=".75"><title>${o.labels[i]} · ${b.name}: ${v.toLocaleString()}</title></rect>`)));
    o.lines.forEach((l) => { s += `<polyline fill="none" stroke="${l.color}" stroke-width="2.2" ${l.dash ? 'stroke-dasharray="5 4"' : ''} points="${l.values.map((v, i) => x(i) + ',' + yl(v)).join(' ')}"/>`; l.values.forEach((v, i) => (s += `<circle cx="${x(i)}" cy="${yl(v)}" r="2.6" fill="${l.color}"><title>${o.labels[i]} · ${l.name}: ${(o.fmtR || ((z) => z.toFixed(3)))(v)}</title></circle>`)); });
    (o.marks || []).forEach((m) => (s += `<line x1="${x(m.at)}" x2="${x(m.at)}" y1="${T}" y2="${T + ih}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="3 3"/><text x="${x(m.at) + 4}" y="${T + ih - 6}" class="cl" fill="#f59e0b">${m.label}</text>`));
    o.labels.forEach((lb, i) => { if (n < 16 || i % Math.ceil(n / 15) === 0) s += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="cl">${lb}</text>`; });
    return s + '</svg>' + FT.chart.legend([...o.bars, ...o.lines]);
  },
  legend: (items) => `<div class="legend">${items.map((i) => `<span><i style="background:${i.color}"></i>${i.name}</span>`).join('')}</div>`,
  // overlaid distributions for two windows
  hist(o) {
    const W = o.w || 520, H = o.h || 200, L = 36, T = 10, B = 26, iw = W - L - 10, ih = H - T - B, n = o.a.length;
    const m = Math.max(...o.a, ...o.b, 1e-9), bw = iw / n;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Distribution in window A and window B">`;
    for (let k = 0; k <= 3; k++) { const yy = T + ih - (k / 3) * ih; s += `<line x1="${L}" x2="${L + iw}" y1="${yy}" y2="${yy}" class="grid"/><text x="${L - 4}" y="${yy + 4}" text-anchor="end" class="cl">${Math.round((m * k * 100) / 3)}%</text>`; }
    o.a.forEach((v, i) => (s += `<rect x="${L + i * bw + 2}" y="${T + ih - (v / m) * ih}" width="${bw / 2 - 2}" height="${(v / m) * ih}" fill="${o.ca || '#60a5fa'}" rx="2"><title>${o.labels[i]} · A ${(v * 100).toFixed(1)}%</title></rect>`));
    o.b.forEach((v, i) => (s += `<rect x="${L + i * bw + bw / 2}" y="${T + ih - (v / m) * ih}" width="${bw / 2 - 2}" height="${(v / m) * ih}" fill="${o.cb || '#f472b6'}" rx="2"><title>${o.labels[i]} · B ${(v * 100).toFixed(1)}%</title></rect>`));
    o.labels.forEach((lb, i) => (s += `<text x="${L + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" class="cl">${lb}</text>`));
    return s + '</svg>';
  },
  // XY line chart (e.g. PR curve)
  xy(o) {
    const W = o.w || 360, H = o.h || 240, L = 40, T = 10, B = 30, iw = W - L - 12, ih = H - T - B;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart">`;
    for (let k = 0; k <= 4; k++) { const v = k / 4; s += `<line x1="${L}" x2="${L + iw}" y1="${T + ih - v * ih}" y2="${T + ih - v * ih}" class="grid"/><text x="${L - 4}" y="${T + ih - v * ih + 4}" text-anchor="end" class="cl">${v.toFixed(2)}</text><text x="${L + v * iw}" y="${H - 14}" text-anchor="middle" class="cl">${v.toFixed(2)}</text>`; }
    o.series.forEach((sr) => (s += `<polyline fill="none" stroke="${sr.color}" stroke-width="2" points="${sr.pts.map((p) => L + p[0] * iw + ',' + (T + ih - p[1] * ih)).join(' ')}"/>`));
    s += `<text x="${L + iw / 2}" y="${H - 1}" text-anchor="middle" class="cl">${o.xl || ''}</text><text x="10" y="${T + ih / 2}" class="cl" transform="rotate(-90 10 ${T + ih / 2})" text-anchor="middle">${o.yl || ''}</text>`;
    return s + '</svg>' + FT.chart.legend(o.series);
  },
  hbars(items, fmt) { // [{label, value, color}]
    const m = Math.max(...items.map((i) => Math.abs(i.value)), 1e-9);
    return `<div class="hbars">${items.map((i) => `<div class="hb"><span class="hbl">${FT.chart.esc(i.label)}</span><span class="hbt"><span style="width:${(Math.abs(i.value) / m) * 100}%;background:${i.color || 'var(--accent)'}"></span></span><span class="hbv">${fmt ? fmt(i.value) : i.value.toFixed(2)}</span></div>`).join('')}</div>`;
  },
};

// Force-directed entity graph drawn on SVG, interactive (drag, click).
FT.forceGraph = function (el, g, onPick) {
  const W = el.clientWidth || 700, H = 420, N = g.nodes.map((n, i) => Object.assign(n, { x: W / 2 + Math.cos(i) * 120 * (n.depth + 1) * 0.6, y: H / 2 + Math.sin(i) * 120 * (n.depth + 1) * 0.6, vx: 0, vy: 0 }));
  const byId = {}; N.forEach((n) => (byId[n.id] = n));
  const E = g.edges.map((e) => ({ s: byId[e.a], t: byId[e.b], e }));
  for (let it = 0; it < 260; it++) {
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) { const a = N[i], b = N[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy + 0.01; const f = 420 / d2; a.vx += dx * f * 0.05; a.vy += dy * f * 0.05; b.vx -= dx * f * 0.05; b.vy -= dy * f * 0.05; }
    E.forEach(({ s, t }) => { const dx = t.x - s.x, dy = t.y - s.y, d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 55) * 0.04; s.vx += (dx / d) * f; s.vy += (dy / d) * f; t.vx -= (dx / d) * f; t.vy -= (dy / d) * f; });
    N.forEach((n) => { n.vx += (W / 2 - n.x) * 0.012; n.vy += (H / 2 - n.y) * 0.02; n.x += n.vx * 0.5; n.y += n.vy * 0.5; n.vx *= 0.6; n.vy *= 0.6; n.x = Math.max(20, Math.min(W - 20, n.x)); n.y = Math.max(20, Math.min(H - 20, n.y)); });
  }
  const col = { account: '#60a5fa', device: '#a78bfa', merchant: '#34d399', other: '#94a3b8' };
  const draw = () => {
    let s = `<svg viewBox="0 0 ${W} ${H}" class="graph">`;
    E.forEach(({ s: a, t, e }) => (s += `<line x1="${a.x}" y1="${a.y}" x2="${t.x}" y2="${t.y}" stroke="${e.fraud ? '#f87171' : e.type === 'used' ? '#a78bfa' : '#64748b'}" stroke-width="${Math.min(4, 1 + e.n * 0.4)}" stroke-opacity=".6" ${e.type === 'used' ? 'stroke-dasharray="4 3"' : ''}><title>${FT.chart.esc(e.reason)}, ${e.n} payment(s)${e.fraud ? ' · ' + e.fraud + ' confirmed fraud' : ''}</title></line>`));
    N.forEach((n) => {
      const r = g.root.includes(n.id) ? 13 : n.hub ? 10 : 8;
      s += `<g class="gn" data-id="${FT.chart.esc(n.id)}" transform="translate(${n.x},${n.y})"><circle r="${r}" fill="${col[n.kind]}" stroke="${n.risky ? '#f87171' : g.root.includes(n.id) ? '#fbbf24' : 'transparent'}" stroke-width="3"/>${n.hub ? `<circle r="${r + 4}" fill="none" stroke="#94a3b8" stroke-dasharray="2 2"/>` : ''}<text y="${r + 12}" text-anchor="middle" class="gl">${FT.chart.esc(n.id)}${n.hub ? ' (hub)' : ''}</text><title>${FT.chart.esc(n.id)} · ${n.kind} · ${n.deg} txns${n.risky ? ' · received confirmed fraud' : ''}${n.hub ? ' · hub, not expanded' : ''}</title></g>`;
    });
    el.innerHTML = s + '</svg>';
  };
  draw();
  let drag = null;
  el.onmousedown = (ev) => { const gEl = ev.target.closest('.gn'); if (gEl) { drag = byId[gEl.dataset.id]; onPick && onPick(drag); } };
  el.onmousemove = (ev) => { if (!drag) return; const svg = el.querySelector('svg'), r = svg.getBoundingClientRect(); drag.x = ((ev.clientX - r.left) / r.width) * W; drag.y = ((ev.clientY - r.top) / r.height) * H; draw(); };
  el.onmouseup = el.onmouseleave = () => (drag = null);
};

// 3D entity graph on canvas: 3D force layout, drag to rotate, wheel to zoom, click to pick. No libraries.
FT.graph3D = function (el, g, onPick) {
  cancelAnimationFrame(FT._g3d || 0);
  const W = el.clientWidth || 700, H = 420, dpr = window.devicePixelRatio || 1;
  el.innerHTML = `<canvas class="graph" style="cursor:grab" width="${W * dpr}" height="${H * dpr}"></canvas>`;
  const cv = el.firstChild, cx = cv.getContext('2d'); cx.scale(dpr, dpr);
  const N = g.nodes.map((n, i) => ({ n, x: Math.cos(i * 2.4) * 80, y: Math.sin(i * 2.4) * 80, z: ((i % 7) - 3) * 25, vx: 0, vy: 0, vz: 0 }));
  const by = {}; N.forEach((p) => (by[p.n.id] = p));
  const E = g.edges.map((e) => ({ a: by[e.a], b: by[e.b], e })).filter((e) => e.a && e.b);
  for (let it = 0; it < 220; it++) {
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) { const a = N[i], b = N[j], dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z, d2 = dx * dx + dy * dy + dz * dz + 0.1, f = 600 / d2; a.vx += dx * f; a.vy += dy * f; a.vz += dz * f; b.vx -= dx * f; b.vy -= dy * f; b.vz -= dz * f; }
    E.forEach(({ a, b }) => { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, f = (d - 50) * 0.03; a.vx += (dx / d) * f; a.vy += (dy / d) * f; a.vz += (dz / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f; b.vz -= (dz / d) * f; });
    N.forEach((p) => { p.vx -= p.x * 0.01; p.vy -= p.y * 0.01; p.vz -= p.z * 0.01; p.x += p.vx * 0.5; p.y += p.vy * 0.5; p.z += p.vz * 0.5; p.vx *= 0.6; p.vy *= 0.6; p.vz *= 0.6; });
  }
  const maxR = Math.max(1, ...N.map((p) => Math.hypot(p.x, p.y, p.z))); N.forEach((p) => { p.x *= 170 / maxR; p.y *= 170 / maxR; p.z *= 170 / maxR; }); // fit to a fixed sphere so nothing passes the camera
  const col = { account: '#60a5fa', device: '#a78bfa', merchant: '#34d399', other: '#94a3b8' };
  let yaw = 0.6, pitch = 0.35, zoom = 1.6, auto = true, drag = null, moved = false, proj = [];
  const mute = getComputedStyle(document.documentElement).getPropertyValue('--mute') || '#8b9bc4';
  function project(p) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const x = p.x * cy - p.z * sy, z1 = p.x * sy + p.z * cy, y = p.y * cp - z1 * sp, z = p.y * sp + z1 * cp;
    const s = (zoom * 380) / Math.max(80, 380 + z); return { X: W / 2 + x * s, Y: H / 2 + y * s, s, z };
  }
  function draw() {
    if (!cv.isConnected) return;
    if (auto && !drag) yaw += 0.003;
    cx.clearRect(0, 0, W, H);
    proj = N.map((p) => Object.assign(project(p), { p }));
    E.forEach(({ a, b, e }) => { const A = proj[N.indexOf(a)], B = proj[N.indexOf(b)]; cx.strokeStyle = e.fraud ? 'rgba(248,113,113,.75)' : e.type === 'used' ? 'rgba(167,139,250,.45)' : 'rgba(100,116,139,.5)'; cx.lineWidth = Math.min(3, 0.6 + e.n * 0.3); cx.setLineDash(e.type === 'used' ? [4, 3] : []); cx.beginPath(); cx.moveTo(A.X, A.Y); cx.lineTo(B.X, B.Y); cx.stroke(); });
    cx.setLineDash([]);
    proj.slice().sort((a, b) => b.z - a.z).forEach((q) => {
      const n = q.p.n, r = Math.max(1, (g.root.includes(n.id) ? 9 : n.hub ? 7 : 5.5) * q.s * 0.7);
      cx.globalAlpha = Math.max(0.35, Math.min(1, 1.2 - q.z / 300));
      cx.fillStyle = col[n.kind]; cx.beginPath(); cx.arc(q.X, q.Y, r, 0, 7); cx.fill();
      if (n.risky || g.root.includes(n.id)) { cx.strokeStyle = n.risky ? '#f87171' : '#fbbf24'; cx.lineWidth = 2.5; cx.stroke(); }
      if (n.hub) { cx.strokeStyle = '#94a3b8'; cx.setLineDash([2, 2]); cx.beginPath(); cx.arc(q.X, q.Y, r + 4, 0, 7); cx.stroke(); cx.setLineDash([]); }
      if (g.root.includes(n.id) || q.s > 1.9) { cx.fillStyle = mute; cx.font = '10px sans-serif'; cx.textAlign = 'center'; cx.fillText(n.id, q.X, q.Y + r + 11); }
    });
    cx.globalAlpha = 1;
    FT._g3d = requestAnimationFrame(draw);
  }
  cv.onmousedown = (e) => { drag = { x: e.clientX, y: e.clientY }; moved = false; cv.style.cursor = 'grabbing'; };
  cv.onmousemove = (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) moved = true; yaw += dx * 0.01; pitch = Math.max(-1.4, Math.min(1.4, pitch + dy * 0.01)); drag = { x: e.clientX, y: e.clientY }; auto = false; };
  cv.onmouseup = (e) => {
    cv.style.cursor = 'grab'; drag = null; if (moved) return;
    const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    let best = null; proj.forEach((q) => { const d = Math.hypot(q.X - mx, q.Y - my); if (d < 14 && (!best || d < best.d)) best = { d, q }; });
    if (best && onPick) onPick(best.q.p.n);
  };
  cv.onmouseleave = () => { drag = null; cv.style.cursor = 'grab'; };
  cv.onwheel = (e) => { e.preventDefault(); zoom = Math.max(0.5, Math.min(5, zoom * (e.deltaY < 0 ? 1.1 : 0.9))); };
  el.onmousedown = el.onmousemove = el.onmouseup = el.onmouseleave = null;
  draw();
};

// Landing hero: a slowly rotating 3D network with the four loop stages and pulses travelling around the loop.
FT.heroLoop = function (cv) {
  if (!cv) return; cancelAnimationFrame(FT._hero || 0);
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth || 460, H = cv.clientHeight || 420;
  cv.width = W * dpr; cv.height = H * dpr; const cx = cv.getContext('2d'); cx.scale(dpr, dpr);
  const r = FT.rng(7), pts = [];
  for (let i = 0; i < 140; i++) { const u = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u * u), R = 120 + r() * 40; pts.push([R * s * Math.cos(th), R * u, R * s * Math.sin(th), r() < 0.08]); }
  const links = []; pts.forEach((p, i) => pts.forEach((q, j) => { if (j > i && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 42) links.push([i, j]); }));
  const stages = [['DETECT', '#3b82f6'], ['CONNECT', '#22d3ee'], ['MONITOR', '#f59e0b'], ['FEEDBACK', '#34d399']].map((s, k) => ({ s: s[0], c: s[1], a: (k / 4) * Math.PI * 2 }));
  let t = 0;
  const pr = (x, y, z, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw), X = x * c - z * s, Z = x * s + z * c, Y = y * 0.94 - Z * 0.34, Z2 = y * 0.34 + Z * 0.94, k = 420 / (420 + Z2); return [W / 2 + X * k, H / 2 + Y * k, k, Z2]; };
  function draw() {
    if (!cv.isConnected) return;
    t += 0.004; cx.clearRect(0, 0, W, H);
    const P2 = pts.map((p) => pr(p[0], p[1], p[2], t));
    cx.lineWidth = 0.6; links.forEach(([i, j]) => { const a = P2[i], b = P2[j]; cx.strokeStyle = `rgba(96,165,250,${0.08 + 0.18 * Math.min(a[2], b[2]) ** 3})`; cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke(); });
    P2.forEach((q, i) => { cx.fillStyle = pts[i][3] ? 'rgba(248,113,113,.95)' : `rgba(147,197,253,${0.3 + 0.5 * q[2] ** 2})`; cx.beginPath(); cx.arc(q[0], q[1], (pts[i][3] ? 3 : 1.6) * q[2], 0, 7); cx.fill(); });
    // loop ring
    const ring = []; for (let k = 0; k <= 64; k++) { const a = (k / 64) * Math.PI * 2; ring.push(pr(Math.cos(a) * 160, 0, Math.sin(a) * 160, t * 0.6)); }
    cx.strokeStyle = 'rgba(34,211,238,.35)'; cx.lineWidth = 1.5; cx.beginPath(); ring.forEach((q, k) => (k ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1]))); cx.stroke();
    for (let p = 0; p < 3; p++) { const a = t * 3 + (p * Math.PI * 2) / 3, q = pr(Math.cos(a) * 160, 0, Math.sin(a) * 160, t * 0.6); cx.fillStyle = '#e0f2fe'; cx.shadowColor = '#22d3ee'; cx.shadowBlur = 12; cx.beginPath(); cx.arc(q[0], q[1], 3 * q[2], 0, 7); cx.fill(); cx.shadowBlur = 0; }
    stages.map((s) => ({ s, q: pr(Math.cos(s.a) * 160, 0, Math.sin(s.a) * 160, t * 0.6) })).sort((a, b) => b.q[3] - a.q[3]).forEach(({ s, q }) => {
      cx.fillStyle = s.c; cx.shadowColor = s.c; cx.shadowBlur = 18; cx.beginPath(); cx.arc(q[0], q[1], 9 * q[2], 0, 7); cx.fill(); cx.shadowBlur = 0;
      cx.font = `700 ${Math.round(11 * q[2])}px Manrope, sans-serif`; cx.textAlign = 'center'; cx.fillStyle = `rgba(230,236,255,${0.4 + 0.6 * q[2] ** 2})`; cx.fillText(s.s, q[0], q[1] - 15 * q[2]);
    });
    FT._hero = requestAnimationFrame(draw);
  }
  draw();
};
