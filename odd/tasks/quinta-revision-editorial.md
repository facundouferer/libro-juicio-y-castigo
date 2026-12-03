# Quinta revisión editorial (v1.4) — requisitos del editor para imprenta

Objetivo: que el PDF que se imprime cumpla los documentos del editor en `docs/version4/`. Rama `feat/quinta-revision-editorial` (desde `main`). Entrega: `ask-on-risk`. Sin runner de tests: la prueba es `node scripts/check-print.mjs` (mide el PDF construido con poppler) más `npm run pdf`, `npm run pdf:imprenta`, `npm run build`, `npm run check`.

## Specs

Fuentes: `docs/version4/NUEVAS INSTRUCCIONES 2doc.doc.md` (NI2), `docs/version4/Guía de maquetación y diseño editorial.docx.md` (Guía), `docs/version4/ejemplos.pdf` (Ej).

- **S1 — Fuentes.** NI2: «Fuentes Type 3 y Helvetica sin embeber: Cualquier imprenta profesional rebota un PDF con fuentes Type 3 o tipografías del sistema no incrustadas.»
- **S2 — Sangrado.** NI2: «Corte y Sangrado (Bleed inexistente): […] Sin los 3 mm de demasía o sangrado técnico, el guillotinado en imprenta va a dejar filetes blancos indeseados en los bordes.»
- **S3 — Norma.** NI2: «Falta de norma PDF/X: El archivo no fue exportado bajo estándares de la industria gráfica (PDF/X-1a o PDF/X-4).» Guía 9.3: «Cantidad total de páginas. Tiene que ser múltiplo del pliego.»
- **S4 — Registro y retícula.** NI2: «Desincronización entre Páginas Enfrentadas (Tragaluz/Registro): Al comparar dos páginas opuestas (pares e impares), las líneas de texto no coinciden en la horizontal.» «Títulos y Jerarquías fuera de Ajuste Reticular: Los títulos y bajadas presentan separaciones irregulares respecto al cuerpo de texto.» Guía 7: «El espacio antes y después de los títulos se mide en renglones.»
- **S5 — Control de párrafo.** NI2: «Ausencia de Control de Párrafo (Keep Options): El texto fluye sin reglas para evitar viudas y huérfanas, derivando en títulos aislados en el margen inferior y líneas sueltas al comienzo de página.» Guía 6.2: «que no quede ningún renglón aislado de un párrafo al inicio ni al final de una página». Guía 7: «nunca solos al pie de una página».
- **S6 — Hifenación.** Guía 6.1: «Máximo 2 renglones seguidos terminados en guion», «No cortar la última palabra de una página», «No cortar nombres propios ni cifras», «No dejar una o dos letras sueltas en un renglón». Criterio: «sin tramos de 3 o más guiones seguidos».
- **S7 — Sangría.** NI2: «Conviven párrafos con sangría y sin sangría en las mismas páginas (ej. pp. 11-12)». Guía 6.3: «El primer párrafo después de un título va sin sangría. Si hay sangría, no se agrega espacio extra entre párrafos. No se mezclan ambos sistemas. Las listas con viñetas o numeración llevan sangría francesa».
- **S8 — Jerarquía.** Guía 7: «Jerarquía invertida: el título de la Parte en p. 241 («La patota de la Brigada») es más chico que el de la crónica de p. 243.» «Títulos duplicados: p. 315 («Una casa con historia» dos veces) y p. 243, donde el título se repite en negrita al inicio del primer párrafo.» Lista de control: «Parte ≥ crónica ≥ subtítulo. Ningún título solo al pie. Sin títulos repetidos.»
- **S9 — Módulos de imagen.** NI2: «1 imagen: ancho completo de la caja, arriba. 2 imágenes: mismo ancho, lado a lado o apiladas. 3 o más: grilla de mitades con la misma regla. Nunca dos anchos distintos en una misma página.» Casos: «p. 33 (166 y 286 pt), p. 157 (151 y 296) y p. 296 (332 y 229)».
- **S10 — Marca de agua.** NI2: «En la zona central de la fotografía inferior aparece visible el texto superpuesto "Activar Windows. Ve a configuración para activar Windows".»
- **S11 — Páginas semivacías.** Ej, caso 1 (pág. 41): «Hay solo tres líneas de texto al inicio de la página, un espacio en blanco desproporcionado en el medio y una foto pegada al pie.» «No se permiten páginas con menos del 60% de texto a menos que sea una portadilla o final de capítulo.»
- **S12 — Retratos y amontonamiento.** Ej, caso 2: «Todos los retratos de la misma serie deben mantener una escala y dimensión uniforme a lo largo de las 322 páginas.» «No se deben apilar fotos documentales e ilustraciones en la misma página». «Si hay una densidad alta de fotos (ej. 4 o 5 seguidas), se deben concentrar en un separata/pliego central de imágenes o intercalar estrictamente cada 2 páginas de texto corrido.»
- **S13 — Erratas.** NI2, tabla «ERRORES DE TXT»: p. 12 «(2010 11)», «cada uno de ellos son partes», «y por un último un anexo final»; p. 13 «EL costo psíquico», «en lo referente a la redacción la serie»; p. 16 «cabe recordar en 1985 la Comisión» (falta «que»), «Punto Final (1) , Obediencia», «Luis Ángel Córdoba (juez)» (solo en uno de tres nombres); p. 320 «Delincuentes (art. )». Guía 6.4: guiones duros de origen («dicta- dura», p. 16).
- **S14 — Blancas.** Guía 9.1: «el PDF tiene 28 páginas totalmente en blanco (8,7%) y otras 45 llenas a menos del 65%. Incluso hay blancas dentro de un capítulo (pp. 254 y 258).» Criterio: «menos páginas en blanco».

Decisiones que la Guía reserva al editor (sección 12) y que NO se toman acá, se mantienen las vigentes: aperturas en impar; fotos al final de cada crónica; interior en color; sin anteportada, portada interior ni cabeceras. Suposición del maquetador: perfil de imprenta FOGRA39 (cambiable por variable de entorno).

## Tasks

- [x] **T1** (S1, S2, S3) — preimpresión: fuentes estáticas incrustadas, folio en la tipografía del libro, PDF de imprenta PDF/X-4 CMYK con sangrado. Ruta: inline. Riesgo: ítem 5 (entrega) — sin dependencias nuevas; requiere `gs`.
- [ ] **T2** (S5, S6, S7, S13) — texto: hifenación, sangría, control de párrafo, erratas. Ruta: inline.
- [ ] **T3** (S4, S8) — jerarquía y títulos. Ruta: inline.
- [ ] **T4** (S9, S10, S11, S12, S14) — imágenes y compaginación. Ruta: inline.
- [ ] **T5** — regenerar ediciones, medir, versión 1.4. Ruta: inline.

## Log

- **L1** (2026-12-02, pedido original): «el archivo PDF que debe imprimirse no cubre todos los requerimientos del editor. El editor hizo unos documentos que deben ser la guía para que el pdf del libro este acorde a sus requerimientos. Para ello debes leer todos los archivo de la carpeta @docs/version4/ y podrás corregir todo el pdf según sus requerimientos.»
- **L2** Línea de base, PDF publicado (322 págs., 5-nov-2026), `node scripts/check-print.mjs`: Type 3 en Source Sans 3 (24 subconjuntos), Helvetica sin incrustar, sangrado 0; 0 de 5.502 renglones de cuerpo fuera de retícula y 0 pliegos fuera de registro; 1.799 renglones en guion (32,7 %), 112 tramos de 3+, 42 páginas terminan en palabra cortada, 223 nombres propios o cifras cortados; 39 párrafos sin sangría; 28 blancas; 42 páginas bajo el 60 %; anchos dispares en pp. 33, 89, 96, 102, 122, 157, 172, 219, 296. Coincide con las mediciones del editor (1.813 / 115 / 28).
- **L3** La Guía y los ejemplos de `docs/version4` son idénticos a los de `docs/version03`; lo nuevo es NI2.
- **L4** T1. Causa del Type 3: Chrome no puede subconjuntar una fuente variable; con las instancias estáticas de `@fontsource/source-sans-3` (ya instalada) incrusta CID TrueType. El folio lo estampaba pdf-lib con Helvetica estándar (nunca se incrusta): ahora es un PDF de folios impreso por Chrome y superpuesto. Imprenta: Ghostscript 10.08 `-dPDFX=4`, CMYK, intención de salida FOGRA39 (perfil del registro de color.org, se descarga a `build/icc/`); los RGB neutros se reescriben como gris antes de convertir para que el texto salga solo en tinta negra. Ningún arte llega al borde de la página: el sangrado es papel blanco. Sin validar con un preflight de Acrobat (no disponible).
