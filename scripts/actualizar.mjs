// Descarga el PVPC (ayer, hoy y mañana) de la API pública de REE,
// lo guarda en data/AAAA-MM-DD.json y, cuando ya están los precios
// de mañana, manda un aviso push por ntfy.sh (una vez al día).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const TZ = 'Europe/Madrid';
const config = JSON.parse(await readFile('config.json', 'utf8'));

function fechaMadrid(offsetDias = 0) {
  const d = new Date(Date.now() + offsetDias * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function horaMadrid() {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
}

async function descargar(fecha) {
  const url = 'https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real'
    + `?start_date=${fecha}T00:00&end_date=${fecha}T23:59&time_trunc=hour`
    + '&geo_trunc=electric_system&geo_limit=peninsular&geo_ids=8741';
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`REE ${res.status} para ${fecha}`);
  const json = await res.json();
  const serie = (json.included || []).find(s => s.id === '1001' || /pvpc/i.test(s.attributes?.title || s.type || ''));
  if (!serie) return null;
  // Agrupa por hora local (si llegan cuartos de hora, hace la media).
  const grupos = new Map();
  for (const v of serie.attributes.values || []) {
    if (!v.datetime?.startsWith(fecha) || typeof v.value !== 'number') continue;
    const clave = v.datetime.slice(0, 13) + v.datetime.slice(-6);
    if (!grupos.has(clave)) grupos.set(clave, { inicio: v.datetime.slice(0, 13) + ':00:00' + v.datetime.slice(-6), valores: [] });
    grupos.get(clave).valores.push(v.value);
  }
  const horas = [...grupos.values()].map(g => ({
    hora: g.inicio.slice(11, 16),
    inicio: g.inicio,
    precio: Math.round(g.valores.reduce((a, b) => a + b, 0) / g.valores.length * 10) / 10000 // €/MWh -> €/kWh
  }));
  return horas.length >= 20 ? horas : null;
}

const fmt = n => n.toFixed(3).replace('.', ',');
const tramo = h => {
  const fin = String((Number(h.hora.slice(0, 2)) + 1) % 24).padStart(2, '0') + ':00';
  return `${h.hora}-${fin}`;
};

await mkdir('data', { recursive: true });
const fechas = [fechaMadrid(-1), fechaMadrid(0), fechaMadrid(1)];
for (const fecha of fechas) {
  try {
    const horas = await descargar(fecha);
    if (!horas) { console.log(`${fecha}: aún sin datos`); continue; }
    const ruta = `data/${fecha}.json`;
    const nuevo = { fecha, unidad: '€/kWh', fuente: 'REE apidatos (PVPC 2.0TD, península)', horas };
    const anterior = existsSync(ruta) ? JSON.parse(await readFile(ruta, 'utf8')) : null;
    if (JSON.stringify(anterior?.horas) !== JSON.stringify(horas)) {
      await writeFile(ruta, JSON.stringify({ ...nuevo, actualizado: new Date().toISOString() }, null, 1) + '\n');
      console.log(`${fecha}: guardadas ${horas.length} horas`);
    } else console.log(`${fecha}: sin cambios`);
  } catch (e) {
    console.error(`${fecha}: ${e.message}`);
  }
}

// Aviso diario con la hora más cara y la más barata de mañana.
const manana = fechas[2];
const rutaEstado = 'data/estado.json';
const estado = existsSync(rutaEstado) ? JSON.parse(await readFile(rutaEstado, 'utf8')) : {};
const forzar = process.env.FORZAR_AVISO === 'true';
if (process.env.PRUEBA === 'true') {
  // Aviso de prueba con los precios de hoy.
  const { horas } = JSON.parse(await readFile(`data/${fechas[1]}.json`, 'utf8'));
  const min = horas.reduce((a, b) => (b.precio < a.precio ? b : a));
  const max = horas.reduce((a, b) => (b.precio > a.precio ? b : a));
  const res = await fetch('https://ntfy.sh/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic: config.ntfyTopic,
      title: 'Prueba: Luz PVPC funcionando ✅',
      message: `Así llegará el aviso diario (precios de hoy):\n🟢 Más barata: ${tramo(min)} · ${fmt(min.precio)} €/kWh\n🔴 Más cara: ${tramo(max)} · ${fmt(max.precio)} €/kWh`,
      tags: ['zap'],
      click: config.appUrl
    })
  });
  console.log(`Aviso de prueba ntfy: ${res.status}`);
}
if (existsSync(`data/${manana}.json`) && (forzar || (horaMadrid() >= 20 && estado.ultimoAviso !== manana))) {
  const { horas } = JSON.parse(await readFile(`data/${manana}.json`, 'utf8'));
  const min = horas.reduce((a, b) => (b.precio < a.precio ? b : a));
  const max = horas.reduce((a, b) => (b.precio > a.precio ? b : a));
  const media = horas.reduce((a, b) => a + b.precio, 0) / horas.length;
  const dia = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(manana + 'T12:00:00Z'));
  const res = await fetch('https://ntfy.sh/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic: config.ntfyTopic,
      title: `Luz mañana, ${dia}`,
      message: `🟢 Más barata: ${tramo(min)} · ${fmt(min.precio)} €/kWh\n🔴 Más cara: ${tramo(max)} · ${fmt(max.precio)} €/kWh\nMedia del día: ${fmt(media)} €/kWh`,
      tags: ['zap'],
      click: config.appUrl + '?dia=manana'
    })
  });
  console.log(`Aviso ntfy: ${res.status}`);
  if (res.ok) {
    estado.ultimoAviso = manana;
    await writeFile(rutaEstado, JSON.stringify(estado, null, 1) + '\n');
  }
} else {
  console.log('Sin aviso en esta ejecución');
}
