# Juicio y Castigo en el Chaco (Vol II)

Sitio web del libro **Juicio y Castigo en el Chaco (Vol II) — Causa Brigada I, II, III**, crónicas de los tres juicios por crímenes de lesa humanidad cometidos en el centro clandestino de detención de la Brigada de Investigaciones de la Policía del Chaco.

Comisión Provincial por la Memoria — Chaco.

El sitio es una sola página: el libro en 3D sobre una mesa, que se hojea como el impreso. Desde ahí se descarga en PDF A5 y en EPUB.

---

## Cómo está armado

El PDF y el EPUB salen del **mismo markdown**, con el **mismo anclaje de imágenes**. El sitio muestra las páginas del PDF: si una crónica cambia, `npm run libro` regenera todo junto.

```
src/content/book/*.md ─┬─→ scripts/build-pdf.mjs   → PDF A5 ─→ npm run pages → el libro 3D (el sitio)
                       └─→ scripts/build-epub.mjs  → EPUB
```

Lo que las une es `src/lib/rehype-anchor-images.mjs`, el plugin que inserta cada fotografía junto al párrafo que ilustra. Los dos destinos lo usan; solo cambia qué markup emite para una imagen.

---

## El anclaje de las imágenes

**El manuscrito original no traía ninguna referencia a imágenes.** Había 105 fotografías por un lado, 241 títulos por el otro, y un archivo de epígrafes suelto. Nada las unía.

El anclaje se construyó leyendo las crónicas y cruzando cada epígrafe con el texto que lo menciona — nombres de sobrevivientes, de represores, de jueces y fiscales; causas; fechas de audiencia. Cada anclaje quedó registrado con un **puntaje de confianza y su razonamiento**.

```
scripts/proposed-anchors.json   ← las propuestas, con su razonamiento
        ↓  scripts/build-image-map.mjs   (valida, resuelve conflictos)
src/data/image-map.json         ← el mapa que consumen el PDF y el EPUB
```

La validación es estricta: un título que no existe se rechaza, y cuando dos imágenes reclaman el mismo título la de menor confianza se corre al título libre más cercano del mismo documento antes de darse por vencida.

### La lista de revisión

`src/data/image-map.json` trae un campo `review` con **los anclajes que conviene que revise una persona**, de menor a mayor confianza. Para verla en limpio:

```bash
npm run revision
```

Corregir un anclaje es editar su entrada en `scripts/proposed-anchors.json` y volver a correr `npm run map`. El mapa se regenera entero y el reparto depende del largo de los textos, así que **puede mover otras fotos ya aprobadas**: hay que revisar el diff antes de aceptarlo.

---

## Las imágenes

Los originales de `src/images/content/` son **278 MB de escaneos y fotografías de prensa de archivo**. No se publican nunca: quedan versionados como material de archivo y todo lo que llega al navegador se deriva de ellos por adelantado.

```bash
npm run images
```

| Destino | Qué genera | Peso |
|---|---|---|
| `public/img/` | AVIF y WebP responsive, más un placeholder de 12 px | 54 MB |
| `build/print/` | Masters a 1750 px para el PDF A5 | 30 MB |
| `build/epub/` | Derivados a 1400 px para el EPUB | 17 MB |

Se derivan una vez y se comitean. **La compilación en CI no toca ninguna imagen** — 105 escaneos de archivo no entran en el presupuesto de un runner de GitHub Actions.

### Calidad de impresión

De las 105 imágenes, **22 no llegan a 300 dpi al ancho de caja de un A5** y **8 están por debajo de 200 dpi**. No es un impedimento para el PDF digital, pero en la maqueta de impresión esas 8 quedan limitadas a media caja: a ese tamaño su blandura se lee como una foto de archivo chica y no como un defecto.

Son: `002, 005, 027, 053, 055, 077, 078, 098`. Si aparecieran originales de mejor resolución, reemplazarlos en `src/images/content/` y volver a correr `npm run images` alcanza.

---

## Comandos

```bash
npm install

# Preparar el contenido (una vez, o cuando cambie el material)
npm run normalize      # los .md originales → src/content/book con frontmatter
npm run captions       # epigrafes-images-contenido.md → captions.json
npm run map            # las propuestas de anclaje → image-map.json
npm run images         # 278 MB de originales → todos los derivados

# Desarrollo
npm run dev
npm run build          # Astro
npm run check          # verifica que no falte ningún asset ni ninguna imagen

# Después de cualquier cambio de contenido, fotos o maqueta
npm run libro          # PDF, EPUB, libro 3D e imprenta (PDF y Draw): siempre la misma edición

# Cada edición por separado (npm run check falla si no coinciden)
npm run pdf            # A5, 300+ páginas, con folios e índice interno
npm run epub           # EPUB 3 reflowable
npm run downloads      # registra el peso real de ambos en downloads.json

# La edición para retocar el diseño (después de npm run pdf)
npm run odg            # el libro completo como dibujo de LibreOffice Draw
```

`npm run shots` levanta capturas del sitio en `build/shots/` para revisión visual.

---

## El PDF

A5 (148 × 210 mm), fondo claro y letras oscuras para que sea barato imprimir.

Lo pagina **Chrome**, no un polyfill: su motor resuelve viudas, huérfanas y cortes de figura mejor que cualquier alternativa en JavaScript, y ya está instalado. Después `pdf-lib` estampa los folios y arma el índice interno — Chrome no sabe saltear la tapa al numerar.

- Ninguna imagen se corta entre páginas ni ocupa más de una hoja.
- Ninguna imagen está rotada: no hace falta girar el libro.
- Los folios arrancan después de la tapa y la contratapa.
- El índice interno tiene 234 marcadores navegables.
- Caja de 40 renglones de 12,5 pt, márgenes espejados (lomo 18 mm, corte 13 mm) y fotos de fin de crónica ancladas al pie o a la cabeza de página.

### PDF de imprenta

`npm run pdf:imprenta` (después de `npm run pdf`) toma el PDF final y escribe `build/imprenta/juicio-y-castigo-en-el-chaco-vol-2-imprenta.pdf`, que no se publica: cada página va sobre una hoja de 174 × 236 mm con el corte A5 (`TrimBox`), 3 mm de sangrado (`BleedBox`) y marcas de corte de 0,25 pt en negro registro fuera del sangrado; al final agrega blancos hasta que el total sea múltiplo de 16. El contenido no se escala. El PDF de descarga sigue siendo A5 limpio.

El archivo sale como **PDF/X-4** (lo exporta Ghostscript: `brew install ghostscript`): todo el color pasa a CMYK con el perfil de la condición de impresión incrustado como intención de salida, y el texto y los grises neutros van solo en tinta negra. Por defecto el perfil es FOGRA39 (offset sobre papel estucado), que se descarga una vez del registro del ICC a `build/icc/`. Si la imprenta pide otro: `IMPRENTA_ICC=/ruta/perfil.icc IMPRENTA_CONDICION="FOGRA47" npm run pdf:imprenta`.

### Medir el PDF

`node scripts/check-print.mjs [archivo.pdf]` mide el PDF construido (con poppler: `pdffonts`, `pdfinfo`, `pdftotext`, `pdftohtml`) contra los criterios del editor: fuentes Type 3 o sin incrustar, corte y sangrado, total múltiplo de 16, renglones fuera de retícula, tramos de 3 o más guiones seguidos, páginas que terminan en palabra cortada, nombres propios cortados, párrafos sin sangría, renglones sueltos, páginas en blanco o por debajo del 60 % y anchos de imagen dispares. Cada hallazgo lleva su página; `--verbose` los lista todos y `--json salida.json` los guarda.

### Edición para LibreOffice Draw

Hay dos copias, y ninguna se publica en el sitio:

- `build/imprenta/juicio-y-castigo-en-el-chaco-vol-2-editable.odg`, para que la imprenta corrija el texto si hace falta. La genera `npm run libro`, siempre con la edición vigente. Si alguien la editó y guardó ahí mismo, la próxima generación la conserva aparte como `…-editado-<fecha>.odg`.
- `draw/juicio-y-castigo-en-el-chaco-vol-2.odg`, la que se retoca a mano. Solo la escribe `npm run odg` (después de `npm run pdf`), que la pisa.

Las dos son el libro completo, una página de Draw por página del PDF, para seguir retocando el diseño a mano. Cada archivo lleva adentro todo lo que necesita: las fotos y las tipografías (Source Sans 3 y Oswald, ambas con licencia SIL Open Font).

- El texto corrido de cada página es una sola caja por tramo de párrafos consecutivos: es continuo y se reacomoda al editarlo. Draw no encadena cajas entre páginas, así que el texto no pasa solo de una página a la siguiente.
- Cada foto es una imagen suelta; filetes y recuadros son líneas y rectángulos.
- El folio es un campo de número de página: acompaña a las páginas si se agregan, se quitan o se reordenan.
- Las páginas usan dos páginas maestras, `Recto` y `Verso`, con los márgenes espejados del libro.
- Los cortes de línea son los del PDF: donde Chrome partió una palabra, el texto lleva un guion opcional. LibreOffice mide la tipografía apenas distinto, de modo que en unas pocas páginas (5 de 334 con LibreOffice 26.8) alguna palabra cambia de renglón dentro de su párrafo.

Draw trabaja en RGB: un PDF exportado desde ahí no lleva las marcas de corte, el sangrado ni la conversión a CMYK del PDF de imprenta.

Lo que se retoque en Draw no vuelve al sitio, al PDF ni al EPUB, que se siguen armando desde `src/`.

## El EPUB

EPUB 3 reflowable, escrito directamente y no a través de un conversor: el libro son 24 documentos de estructura conocida, y armar el contenedor a mano deja el orden de lectura, la navegación y el tamaño de las imágenes exactamente como los necesita un celular.

Incluye documento de navegación EPUB 3, `toc.ncx` para lectores viejos y metadatos de accesibilidad.

---

## Accesibilidad

El texto alternativo de cada fotografía es **el epígrafe que escribió el archivo**. Nada se describe por conjetura: una imagen sin epígrafe se declara decorativa en lugar de inventarle una descripción. Son fotografías de víctimas y de represores en un libro sobre terrorismo de Estado; describir de más sería afirmar cosas que nadie afirmó.

El libro 3D necesita JavaScript y WebGL. Sin WebGL, el sitio ofrece el PDF y el EPUB.

---

## Publicación

GitHub Pages, vía `.github/workflows/deploy.yml` en cada push a `main`.

El workflow toma `SITE_BASE` del nombre del repositorio. Para un sitio de usuario u organización (`<usuario>.github.io`), poner `SITE_BASE: /`.

**Antes del primer deploy** hay que habilitar Pages en la configuración del repositorio, con origen *GitHub Actions*.

---

## Estructura

```
source/content-original/   Los .md tal como llegaron, intactos
src/
  content/book/            Los mismos textos con frontmatter tipado
  data/                    Todo lo generado: mapa de imágenes, epígrafes, índices
  images/content/          105 originales de archivo (278 MB, no se publican)
  edificio/                19 planos y modelos 3D de la ex Brigada
  components/              Los íconos
  lib/                     El plugin de anclaje, la paleta y la configuración
  scripts/libro3d.ts       La escena del libro 3D
  styles/                  cpm.css (design system) · book.css (sitio) · print.css (A5)
scripts/                   Normalización, epígrafes, mapa, imágenes, PDF, EPUB
public/descargas/          El PDF y el EPUB que se descargan desde el sitio
draw/                      La edición para LibreOffice Draw (npm run odg)
```

---

## Pendiente

- **Los 19 planos del edificio no tienen epígrafe.** El sitio ya no los muestra; los originales siguen en `src/edificio/`.
- **Créditos y legales**: ISBN, colofón y licencia. El colofón ya lista los créditos fotográficos derivados de los propios epígrafes; 32 de 105 imágenes no tienen crédito asentado en el archivo.
- **La lista de revisión editorial** de los anclajes de imagen (`npm run revision`).
