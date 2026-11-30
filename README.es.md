# FACE BRAWL

*Sube una cara. La IA la convierte en pixel art. Destrózala.* · [Read it in English](README.md)

Hecho por [Marabunta Labs](https://github.com/marabunta-labs) · juega en https://face-brawl.vercel.app

Juego de peleas en el navegador donde **tú eres el luchador**: le das una foto (o te la haces con la webcam o el
móvil), detecta la cara, la recorta, la pasa a pixel art y se la pega a un boxeador. Cada golpe que recibes daña la
foto real: moratones, ojos hinchados, cortes con sangre. 1 jugador contra la CPU, 2 jugadores y escalera Arcade.
Todo corre en el navegador: sin servidor ni compilación, y tus fotos no salen de tu dispositivo.

## Ejecutar

    npm start        # o: python3 -m http.server 8080
    # abre http://localhost:8080

Vale cualquier servidor de archivos estáticos. La primera vez hace falta conexión (modelo y runtime de MediaPipe por
CDN); sin ella el editor de rasgos se abre con valores por defecto.

## Qué trae

- **Cara** – MediaPipe Face Landmarker (468 puntos) + editor para ajustarla, recorte por contorno y **pelo** (hair
  segmenter), 5 etapas de daño realistas pintadas sobre la foto y pixelado a 40×40 (48×48 con pelo) con paleta común.
  Modo «Sin pixelar (HD)» a 3×.
- **Dos cuerpos de sprites** – Boxeador PRO y Boxeadora, sin cabeza, con tu cara en el cuello. **El tono de piel del
  cuerpo sigue al de tu cara** y se puede cambiar a mano (6 tonos).
- **Golpes** – cadena jab → cross → uppercut (repite puñetazo; el uppercut necesita que el cross conecte), adelante + puñetazo = cross, patada, barrido, agarre, dash, parry, golpes aéreos y el **SÚPER «ráfaga»**: con la barra llena el luchador
  carga, se lanza y atrapa al rival en una lluvia de golpes que acaba en uppercut.
- **Modos** – 1 jugador (fácil/normal/difícil), 2 jugadores (en ambos cada luchador puede ser una foto, un personaje guardado o de ejemplo elegido en las caras, o uno 🎲 aleatorio) y Arcade (hasta que guardes personajes propios usa los rivales de ejemplo de `assets/demo-rivals/`). Personajes guardados, rankings y estadísticas en
  el navegador.
- **Escenarios** – 6 incluidos o **tu propia foto** convertida en escenario (suelo fijo, zoom y encuadre).
- **Móvil como mando o cámara** – QR → `pad.html` (mando) o `photo.html` (envía fotos de caras o lugares). Conexión
  directa WebRTC (PeerJS); internet solo para emparejar.
- **Idiomas** – inglés y español según el navegador, cambiable en ⚙ Ajustes. Añadir uno es un archivo.
- Repetición en vídeo, teclas reasignables y música generada con WebAudio.

## Controles

| | P1 | P2 |
|---|---|---|
| Mover | A / D | ← / → |
| Saltar / Bloquear | W / S | ↑ / ↓ |
| Puñetazo / Patada / Super | F / G / H | K / L / J |

Contra la CPU valen ambos juegos de teclas. Pausa: Esc o P. Las teclas se reasignan en ⚙ Ajustes.

## Móvil y despliegue

Con el juego publicado en internet (HTTPS) el móvil **no necesita estar en el mismo Wi-Fi**: los dispositivos se encuentran
a través del servidor público gratuito de PeerJS y luego hablan directamente (WebRTC), también con datos móviles. En raros
casos (operadoras o redes corporativas estrictas) no se puede abrir la conexión directa; entonces prueba el mismo Wi-Fi o
añade un servidor TURN. En `localhost` sí hace falta el mismo Wi-Fi y escribir la IP del equipo en el diálogo.

Para publicarlo basta cualquier hosting estático con HTTPS. Para **Vercel**: importa el repositorio, *Framework Preset: Other*, sin
comando de build y con la raíz como directorio de salida (`vercel.json` ya añade cabeceras). SEO: `index.html` trae título, descripción,
Open Graph, JSON-LD, `sitemap.xml` y `robots.txt`; cuando tengas la URL real ejecuta `node scripts/set-site-url.mjs https://tu-dominio.com`.
También vale GitHub Pages (Settings → Pages → *Deploy from a branch* → `main` / raíz). El repositorio incluye algunas fotos de ejemplo de personajes públicos (`test-faces/` y sus versiones pixel art en
`assets/menu-faces/`, que decoran el título). Bórralas si prefieres: el título usará entonces caras de dibujo.
`.vercelignore` deja `test-faces/` (solo lo usa el laboratorio) y `scripts/` fuera del despliegue en Vercel.

Analítica (opcional): `consent-ga.js` muestra el aviso de cookies y carga Google Analytics 4 solo si el visitante acepta. No hace nada
mientras el atributo `data-ga-id` de su etiqueta `<script>` (en `index.html` y `legal.html`) esté vacío; para activarlo pon ahí tu ID de
medición (`data-ga-id="G-XXXXXXXXXX"`).

Privacidad y términos: [`legal.html`](legal.html). Licencia MIT: [`LICENSE`](LICENSE).

## Añadir un idioma

1. Copia `js/locales/en.js` a `js/locales/xx.js` y traduce los valores (mantén las claves y los `{marcadores}`).
2. Añade una línea a `LANGS` en `js/i18n.js`.

Las claves que falten caen al inglés.

## Laboratorio

`anim-editor.html` ejecuta el motor real en una página (combates en vivo, muecas × daño, heridas, clones, escenarios,
pipeline de la cara, hoja de animaciones). Pon tus fotos de prueba en `test-faces/` y lista sus
nombres en `test-faces/faces.json`, o sube una desde la página. Las fotos de ejemplo son de personajes públicos, solo con fines de demostración y sin ninguna relación con ellos.

La estructura de carpetas y los créditos están en [README.md](README.md).
