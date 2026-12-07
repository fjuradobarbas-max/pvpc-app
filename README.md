# ⚡ Precio de la luz PVPC

Web instalable (PWA) para iOS y Android con el precio PVPC por horas en una gráfica, con filtro **ayer / hoy / mañana**, y un aviso diario con la hora más barata y la más cara de mañana.

**App:** https://fjuradobarbas-max.github.io/pvpc-app/

## Cómo funciona

- **Datos:** API pública de Red Eléctrica (`apidatos.ree.es`), sin token. PVPC 2.0TD, península, en €/kWh (energía + peajes y cargos, sin impuestos).
- **GitHub Action** (`.github/workflows/actualizar.yml`): varias veces al día descarga ayer, hoy y mañana y guarda `data/AAAA-MM-DD.json`. REE publica los precios de mañana hacia las 20:15.
- **Aviso diario:** a partir de las 20:30 (hora de Madrid), cuando ya están los precios de mañana, envía una notificación push por [ntfy](https://ntfy.sh) al tema que hay en `config.json`. Solo se envía una vez al día.
- La web lee los JSON del repositorio y, si faltan, intenta la API de REE directamente.

## Recibir la notificación

1. Instala **ntfy** ([iOS](https://apps.apple.com/app/ntfy/id1625396347) · [Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy)).
2. Pulsa **+**, servidor `ntfy.sh`, y suscríbete al tema de `config.json` (`pvpc-1a6b71cd5611`).

Para probarlo: pestaña **Actions → Actualizar precios y avisar → Run workflow**, marcando *Enviar el aviso aunque ya se haya enviado hoy*.

## Añadir a la pantalla de inicio

- **iPhone (Safari):** botón Compartir → *Añadir a pantalla de inicio*.
- **Android (Chrome):** menú ⋮ → *Instalar aplicación* / *Añadir a pantalla de inicio*.
