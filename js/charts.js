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
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart">`;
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
    E.forEach(({ s: a, t, e }) => (s += `<line x1="${a.x}" y1="${a.y}" x2="${t.x}" y2="${t.y}" stroke="${e.fraud ? '#f87171' : e.type === 'used' ? '#a78bfa' : '#64748b'}" stroke-width="${Math.min(4, 1 + e.n * 0.4)}" stroke-opacity=".6" ${e.type === 'used' ? 'stroke-dasharray="4 3"' : ''}><title>${e.a} ${e.type} ${e.b} ×${e.n}${e.fraud ? ' · ' + e.fraud + ' labelled fraud' : ''}</title></line>`));
    N.forEach((n) => {
      const r = g.root.includes(n.id) ? 13 : n.hub ? 10 : 8;
      s += `<g class="gn" data-id="${n.id}" transform="translate(${n.x},${n.y})"><circle r="${r}" fill="${col[n.kind]}" stroke="${n.mule ? '#f87171' : g.root.includes(n.id) ? '#fbbf24' : 'transparent'}" stroke-width="3"/>${n.hub ? `<circle r="${r + 4}" fill="none" stroke="#94a3b8" stroke-dasharray="2 2"/>` : ''}<text y="${r + 12}" text-anchor="middle" class="gl">${n.id}${n.hub ? ' (hub)' : ''}</text><title>${n.id} · ${n.kind} · ${n.deg} txns${n.mule ? ' · synthetic mule' : ''}${n.hub ? ' · hub, not expanded' : ''}</title></g>`;
    });
    el.innerHTML = s + '</svg>';
  };
  draw();
  let drag = null;
  el.onmousedown = (ev) => { const gEl = ev.target.closest('.gn'); if (gEl) { drag = byId[gEl.dataset.id]; onPick && onPick(drag); } };
  el.onmousemove = (ev) => { if (!drag) return; const svg = el.querySelector('svg'), r = svg.getBoundingClientRect(); drag.x = ((ev.clientX - r.left) / r.width) * W; drag.y = ((ev.clientY - r.top) / r.height) * H; draw(); };
  el.onmouseup = el.onmouseleave = () => (drag = null);
};
