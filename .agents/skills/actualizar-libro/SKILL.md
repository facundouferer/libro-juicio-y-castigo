---
name: actualizar-libro
description: Cambiar el contenido o la maqueta del libro Juicio y Castigo en el Chaco y mantener alineados el libro 3D, el PDF de descarga, el EPUB y el PDF de imprenta. Usar ante cualquier pedido de corregir un texto, título o epígrafe, cambiar, mover, agrandar o quitar una foto, ajustar la maqueta, regenerar el libro o el PDF, o cuando `npm run check` avise que las ediciones no están alineadas.
---

# Actualizar el libro

Todo sale de las mismas fuentes, en este orden:

```
source/content-original/ → src/content/book/ ─┬→ PDF de descarga ─┬→ páginas del libro 3D
fotos, epígrafes, mapa, estilos ──────────────┤                   ├→ PDF de imprenta
                                              │                   └→ Draw editable de imprenta
                                              └→ EPUB
```

## 1. Cambiar la fuente

| Pedido | Dónde se cambia |
|---|---|
| Corregir un texto o título | `FIXES` en `scripts/normalize-content.mjs`: `from` / `to` literales, bajo el archivo de origen |
| Corregir un epígrafe o crédito | `source/content-original/epigrafes-images-contenido.md` |
| Reemplazar una foto por otra versión | `src/images/content/`, con el mismo nombre de archivo |
| Tamaño de una foto | `src/data/image-scale.json`: `ficha` (50 %), `caja` (100 %), `plano` (100 %, en página impar propia) |
| Agrandar una foto hasta donde dé su página | `FULL_WIDTH_IMAGES` en `scripts/manifest.mjs` |
| Darle a una foto su propia página | `OWN_PAGE_IMAGES` en `scripts/manifest.mjs` |
| Mover una foto a otro título | `src/data/image-map.json`: pasar su clave de un título a otro en `anchors` (la foto de apertura de un documento está en `document`) |
| Quitar una foto | `src/data/image-map.json`: sacar su clave de `anchors` y sumarla a `skipped`; anotar el motivo en `scripts/image-skip.json`. El archivo de la foto no se borra |
| Título, subtítulo, autor o editorial | `BOOK` en `src/lib/site.mjs` |
| Márgenes, tipografía, renglones del PDF | `src/styles/print.css`; las medidas de caja se repiten en `scripts/build-pdf.mjs` |
| Orden de los documentos | `ENTRIES` en `scripts/manifest.mjs` |

Los manuscritos de `source/content-original/` se conservan como llegaron: las correcciones de texto van en `FIXES`, no sobre el original.

**No editar nunca**, porque se regeneran: `src/content/book/`, `src/data/captions.json`, `headings.json`, `downloads.json`, `libro-pages.json` y `edicion.json`, `public/descargas/`, `public/img/libro/`, `build/`.

### Fotos: dos límites

- La numeración de las fotos es su orden en el libro. Una foto solo puede ir entre la anterior y la siguiente; `npm run check` avisa si la secuencia retrocede. Si el pedido lo exige, consultarlo antes.
- No correr `npm run map` para mover una foto: recalcula el reparto completo y mueve otras ya aprobadas. Si alguna vez se corre por pedido expreso, revisar `git diff src/data/image-map.json` antes de seguir.

Cambiar un título cambia también su identificador. Si ese título tenía fotos, actualizar la clave en `anchors`; si no, `npm run check` las informa como imágenes sin ubicar.

## 2. Regenerar todo

```bash
npm run libro
```

Tarda poco más de un minuto. Necesita Google Chrome, `pdftoppm` (`brew install poppler`) y Ghostscript (`brew install ghostscript`). Si un paso falla, se detiene y no registra la edición: resolver la causa y volver a correrlo. No reemplazarlo por `npm run pdf`, `epub`, `pages` o `pdf:imprenta` sueltos.

## 3. Verificar

```bash
npm run build && npm run check
```

Tiene que terminar en «Libro 3D, PDF, EPUB e imprenta: la misma edición.»

Después, mirar el resultado: abrir la página cambiada en `public/img/libro/p-NNN.jpg` (es la que muestra el libro 3D) y las vecinas. Un cambio de largo puede correr las páginas siguientes; `git status --short public/img/libro` lista todas las que cambiaron.

`src/data/edicion.json` guarda la huella de las fuentes y de cada edición. No editarlo para que el control pase.

## 4. Entregar

- Informar qué páginas cambiaron y si varió el total.
- En un commit van juntos la fuente, `public/descargas/`, `public/img/libro/` y `src/data/`.
- `build/` no se versiona: el PDF y el Draw editable para la imprenta quedan solo en el equipo donde se generaron, en `build/imprenta/`. En otro equipo hay que correr `npm run libro`.

## Lo que queda afuera

- La tapa del libro 3D se dibuja en el sitio con los datos de `BOOK` y la foto de la fachada. El PDF de imprenta trae el interior, no esa tapa.
- Las correcciones que alguien haga en el Draw de `build/imprenta/` no vuelven solas al libro: hay que pasarlas a la fuente. `npm run libro` conserva esa copia aparte como `…-editado-<fecha>.odg`.
- `draw/*.odg` es una copia que se retoca a mano. No se actualiza con `npm run libro` y `npm run odg` la pisa: preguntar antes.
