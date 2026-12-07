'use strict';
const TZ = 'Europe/Madrid';
const REPO_RAW = 'https://raw.githubusercontent.com/fjuradobarbas-max/pvpc-app/main/data/';
const DIAS = { ayer: -1, hoy: 0, manana: 1 };
const cache = {};

const $ = s => document.querySelector(s);
const fmt = n => n.toFixed(3).replace('.', ',');
const fechaMadrid = (off = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + off * 864e5));
const horaMadrid = () => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
const fin = h => String((Number(h.slice(0, 2)) + 1) % 24).padStart(2, '0') + ':00';

// ---------- Datos ----------
async function json(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
function parseREE(j, fecha) {
  const s = (j.included || []).find(x => x.id === '1001' || /pvpc/i.test(x.attributes?.title || x.type || ''));
  if (!s) return null;
  const g = new Map();
  for (const v of s.attributes.values || []) {
    if (!v.datetime?.startsWith(fecha) || typeof v.value !== 'number') continue;
    const k = v.datetime.slice(0, 13) + v.datetime.slice(-6);
    if (!g.has(k)) g.set(k, { hora: v.datetime.slice(11, 13) + ':00', vals: [] });
    g.get(k).vals.push(v.value);
  }
  const horas = [...g.values()].map(x => ({ hora: x.hora, precio: Math.round(x.vals.reduce((a, b) => a + b, 0) / x.vals.length * 10) / 10000 }));
  return horas.length >= 20 ? { fecha, horas } : null;
}
async function cargar(fecha) {
  if (cache[fecha]) return cache[fecha];
  const intentos = [
    () => json(REPO_RAW + fecha + '.json'),
    () => json('data/' + fecha + '.json'),
    async () => parseREE(await json('https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real'
      + `?start_date=${fecha}T00:00&end_date=${fecha}T23:59&time_trunc=hour&geo_trunc=electric_system&geo_limit=peninsular&geo_ids=8741`), fecha)
  ];
  for (const f of intentos) {
    try { const d = await f(); if (d?.horas?.length) return (cache[fecha] = d); } catch (_) { /* siguiente fuente */ }
  }
  return null;
}

// ---------- Vista ----------
let diaActual = 'hoy';

function tile(k, v, d, marca) {
  return `<div class="tile"><div class="k">${marca ? `<i class="m ${marca}"></i>` : ''}${k}</div><div class="v">${v}</div><div class="d">${d || ''}</div></div>`;
}
function mejorFranja(horas, n = 3) {
  let best = null;
  for (let i = 0; i + n <= horas.length; i++) {
    const m = horas.slice(i, i + n).reduce((a, b) => a + b.precio, 0) / n;
    if (!best || m < best.m) best = { i, m };
  }
  return best && { desde: horas[best.i].hora, hasta: fin(horas[best.i + n - 1].hora), m: best.m };
}

async function mostrar(dia) {
  diaActual = dia;
  document.querySelectorAll('.filtros button').forEach(b => b.setAttribute('aria-selected', b.dataset.dia === dia));
  const fecha = fechaMadrid(DIAS[dia]);
  const txt = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(fecha + 'T12:00:00Z'));
  $('#fecha').textContent = txt.charAt(0).toUpperCase() + txt.slice(1);
  $('#tiles').innerHTML = ''; $('#grafica').innerHTML = ''; $('#tooltip').hidden = true;
  $('#mensaje').hidden = false; $('#mensaje').textContent = 'Cargando…';

  const d = await cargar(fecha);
  if (diaActual !== dia) return;
  const tbody = $('#tabla tbody');
  if (!d) {
    $('#mensaje').innerHTML = dia === 'manana'
      ? '🕗 Los precios de mañana aún no están publicados.<br>REE los publica cada día hacia las <b>20:15</b>. Vuelve a mirar más tarde.'
      : 'No se han podido cargar los precios. Revisa la conexión e inténtalo de nuevo.';
    tbody.innerHTML = ''; $('#actualizado').textContent = '';
    document.querySelector('.grafica-card').hidden = true;
    document.querySelector('.tabla-card').hidden = true;
    return;
  }
  document.querySelector('.grafica-card').hidden = false;
  document.querySelector('.tabla-card').hidden = false;
  $('#mensaje').hidden = true;

  const h = d.horas;
  const iMin = h.reduce((a, x, i) => (x.precio < h[a].precio ? i : a), 0);
  const iMax = h.reduce((a, x, i) => (x.precio > h[a].precio ? i : a), 0);
  const media = h.reduce((a, x) => a + x.precio, 0) / h.length;
  const iAhora = dia === 'hoy' ? h.findIndex(x => x.hora.slice(0, 2) === horaMadrid().slice(0, 2)) : -1;
  const franja = mejorFranja(h);

  $('#tiles').innerHTML =
    (iAhora >= 0
      ? tile('Ahora', fmt(h[iAhora].precio), `${h[iAhora].hora}-${fin(h[iAhora].hora)}`)
      : tile('Mejor franja de 3 h', fmt(franja.m), `${franja.desde}-${franja.hasta}`)) +
    tile('Más barata', fmt(h[iMin].precio), `${h[iMin].hora}-${fin(h[iMin].hora)}`, 'barata') +
    tile('Más cara', fmt(h[iMax].precio), `${h[iMax].hora}-${fin(h[iMax].hora)}`, 'cara') +
    tile('Media del día', fmt(media), '€/kWh');

  tbody.innerHTML = h.map((x, i) => `<tr class="${i === iMin ? 'barata' : i === iMax ? 'cara' : ''}"><td>${x.hora}-${fin(x.hora)}</td><td>${fmt(x.precio)}</td></tr>`).join('');
  $('#actualizado').textContent = d.actualizado ? 'Actualizado: ' + new Date(d.actualizado).toLocaleString('es-ES', { timeZone: TZ }) : '';
  grafica(h, iMin, iMax, iAhora);
}

function grafica(h, iMin, iMax, iAhora) {
  const W = 700, H = 300, L = 44, R = 8, T = 12, B = 24;
  const max = Math.max(...h.map(x => x.precio));
  const paso = [0.01, 0.02, 0.025, 0.05, 0.1].find(p => max / p <= 6) || 0.2;
  const top = Math.ceil((max * 1.05) / paso) * paso;
  const y = v => T + (H - T - B) * (1 - v / top);
  const bw = (W - L - R) / h.length;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Precio por hora en €/kWh">`;
  for (let v = 0; v <= top + 1e-9; v += paso) {
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(paso < 0.05 ? 3 : 2).replace('.', ',')}</text>`;
  }
  s += `<rect class="sel" id="sel" x="0" y="${T}" width="${bw}" height="${H - T - B}" visibility="hidden"/>`;
  h.forEach((x, i) => {
    const x0 = L + i * bw + 1, w = Math.max(bw - 2, 1), y0 = y(x.precio), yb = y(0), r = Math.min(4, w / 2, yb - y0);
    const cls = i === iMin ? 'barata' : i === iMax ? 'cara' : (iAhora >= 0 && i < iAhora ? 'dim' : '');
    s += `<path class="bar ${cls}" d="M${x0},${yb}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + w - r}Q${x0 + w},${y0} ${x0 + w},${y0 + r}V${yb}Z"/>`;
    if (i % 3 === 0) s += `<text x="${L + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${x.hora.slice(0, 2)}h</text>`;
  });
  if (iAhora >= 0) {
    const [hh, mm] = horaMadrid().split(':').map(Number);
    const xa = L + (iAhora + mm / 60) * bw;
    s += `<line class="ahora-line" x1="${xa}" x2="${xa}" y1="${T}" y2="${y(0)}"/>`;
  }
  s += `<rect id="hit" x="${L}" y="0" width="${W - L - R}" height="${H}" fill="transparent"/></svg>`;
  const cont = $('#grafica');
  cont.innerHTML = s;

  const svg = cont.querySelector('svg'), tip = $('#tooltip'), sel = svg.querySelector('#sel');
  const mover = ev => {
    const rect = svg.getBoundingClientRect();
    const sx = (ev.clientX - rect.left) * (W / rect.width);
    const i = Math.min(h.length - 1, Math.max(0, Math.floor((sx - L) / bw)));
    sel.setAttribute('x', L + i * bw); sel.setAttribute('visibility', 'visible');
    const etiqueta = i === iMin ? ' · más barata' : i === iMax ? ' · más cara' : '';
    tip.innerHTML = `<b>${h[i].hora}-${fin(h[i].hora)}</b> · ${fmt(h[i].precio)} €/kWh${etiqueta}`;
    tip.hidden = false;
    const card = cont.parentElement.getBoundingClientRect();
    let left = rect.left - card.left + (L + i * bw + bw / 2) * (rect.width / W);
    left = Math.max(90, Math.min(card.width - 90, left));
    tip.style.left = left + 'px';
    tip.style.top = (rect.top - card.top + y(h[i].precio) * (rect.height / H) - 8) + 'px';
  };
  svg.addEventListener('pointermove', mover);
  svg.addEventListener('pointerdown', mover);
  svg.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') { tip.hidden = true; sel.setAttribute('visibility', 'hidden'); } });
}

document.querySelectorAll('.filtros button').forEach(b => b.addEventListener('click', () => {
  history.replaceState(null, '', b.dataset.dia === 'hoy' ? location.pathname : '?dia=' + b.dataset.dia);
  mostrar(b.dataset.dia);
}));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { for (const k in cache) delete cache[k]; mostrar(diaActual); }
});

const inicial = new URLSearchParams(location.search).get('dia');
mostrar(DIAS[inicial] !== undefined ? inicial : 'hoy');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
