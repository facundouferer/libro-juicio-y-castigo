**NUEVAS INSTRUCCIONES 2**  
**Desincronización entre Páginas Enfrentadas (Tragaluz/Registro):** Al comparar dos páginas opuestas (pares e impares), las líneas de texto no coinciden en la horizontal.

**Títulos y Jerarquías fuera de Ajuste Reticular:** Los títulos y bajadas presentan separaciones irregulares respecto al cuerpo de texto.

**Ausencia de Control de Párrafo (*Keep Options*):** El texto fluye sin reglas para evitar viudas y huérfanas, derivando en títulos aislados en el margen inferior y líneas sueltas al comienzo de página.

*   

  **Fuentes Type 3 y Helvetica sin embeber:** Cualquier imprenta profesional rebota un PDF con fuentes Type 3 o tipografías del sistema no incrustadas. Al momento de ripiaren CTP (placas de impresión), las tipografías se van a reemplazar por caracteres extraños o se van a rasterizar como grumos pixelados.

* **Corte y Sangrado (Bleed inexistente):** El PDF es A5 exacto y tiene fotos/ilustraciones que llegan al borde de la página. Sin los 3 mm de demasía o sangrado técnico, el guillotinado en imprenta va a dejar filetes blancos indeseados en los bordes.  
* **Falta de norma PDF/X:** El archivo no fue exportado bajo estándares de la industria gráfica (PDF/X-1a o PDF/X-4).

  **Inconsistencias Estilísticas Rápidas:**

* Conviven párrafos con sangría y sin sangría en las mismas páginas (ej. pp. 11-12) y fallas en la jerarquía de títulos y notas.

*   

  **Fuentes Type 3 y Helvetica sin embeber:** Cualquier imprenta profesional rebota un PDF con fuentes Type 3 o tipografías del sistema no incrustadas. Al momento de ripiaren CTP (placas de impresión), las tipografías se van a reemplazar por caracteres extraños o se van a rasterizar como grumos pixelados.

* **Corte y Sangrado (Bleed inexistente):** El PDF es A5 exacto y tiene fotos/ilustraciones que llegan al borde de la página. Sin los 3 mm de demasía o sangrado técnico, el guillotinado en imprenta va a dejar filetes blancos indeseados en los bordes.  
* **Falta de norma PDF/X:** El archivo no fue exportado bajo estándares de la industria gráfica (PDF/X-1a o PDF/X-4).

  **Inconsistencias Estilísticas Rápidas:**

* Conviven párrafos con sangría y sin sangría en las mismas páginas (ej. pp. 11-12) y fallas en la jerarquía de títulos y notas.

  **Imágenes de anchos dispares (borde naranja superior):**

* **El problema:** La ilustración digital superior (*Aníbal Ponti*) tiene un ancho menor en caja respecto a la fotografía inferior, rompiendo la grilla y la verticalidad del pliego.  
* **Corrección:** Igualar el ancho de ambas piezas al 100% de la caja de texto (o en su defecto, nivelar los márgenes laterales del marco para que compartan la misma línea de eje).

  **Marca de agua de sistema sin activar (borde naranja inferior):**

* **El problema:** En la zona central de la fotografía inferior aparece visible el texto superpuesto *"Activar Windows. Ve a configuración para activar Windows"*.

///

* **Fuentes Type 3:** Son mapas de bits o dibujos vectoriales simples generados por código (muy común cuando un software de programación o una IA compila texto). No contienen información de *hinting* ni datos tipográficos reales. Cuando el procesador de la imprenta (RIP) intenta interpretarlas para sacar las placas de impresión, suele rasterizarlas a baja resolución, pixelar los bordes del texto o directamente rechazarlas.  
* **Helvetica sin embeber:** Si la tipografía no está incrustada dentro del PDF, la máquina del taller gráfico no tiene cómo leer las formas de esas letras. Al no tener la fuente exacta en su sistema, el software de la imprenta la sustituye automáticamente por otra (por ejemplo, Arial o Courier), desarmando todo el diagramado, los saltos de línea y el interlineado de las 322 páginas.

///// CLAUDIA (JyCV2 marcas visual)

**Qué mostró la medición**

* Hay 63 páginas que son solo imágenes. En 62 la imagen arranca en la misma línea, el tope de la caja de texto, y en 49 todas las imágenes miden casi todo el ancho de la caja. Hay una regla y se cumple en la gran mayoría.  
* El problema real son las páginas que mezclan anchos distintos: p. 33 (166 y 286 pt), p. 157 (151 y 296\) y p. 296 (332 y 229). Son 3 páginas.  
* La versión anterior marcaba 9 páginas, y 6 eran falsos positivos: pares de igual ancho puestos lado a lado (pp. 44, 89, 107, 145, 279, 295). Esos funcionan como dísticos y son un recurso válido, el mismo que se pedía para p. 20\. Lo corregí.

**Si el PDF nuevo lo marca.** Sí: juicio-y-castigo-vol2\_MARCAS\_visual.pdf marca ahora pp. 33, 157 y 296 con recuadro naranja y la leyenda “imágenes de anchos dispares”.

**Qué se puede hacer, y sí lo sé**

Es una regla de módulos, y alcanza con escribirla. La propuesta es:

* 1 imagen: ancho completo de la caja, arriba.  
* 2 imágenes: mismo ancho, lado a lado o apiladas.  
* 3 o más: grilla de mitades con la misma regla.  
* Nunca dos anchos distintos en una misma página.

**No es un problema de resolución.** A ancho completo, las imágenes de esas 3 páginas quedan entre unos 180 y 270 ppi, es decir, sin pérdida seria. Se agranda y listo.

Esto va junto a tu decisión 2 (fotos con el texto o agrupadas al final), porque si las fotos se integran a las páginas de texto, buena parte de este problema desaparece.

1. **Cambios por regla, no por página.** Los problemas que son de sistema (hifenación, sangría, jerarquía de Partes, títulos duplicados, regla de imágenes) se piden como un cambio global. Los arreglos puntuales (p. 33, p. 172, infografías) van en una lista con número de página.  
2. **El texto se congela antes de seguir.** Corregilo en el .docx y que Facu lo reimporte desde ahí. Así no se arrastran errores ni se pierde puntuación.  
3. **Cada versión nueva pasa por mis mediciones.** Me la pasás y te digo en minutos qué se arregló y qué se rompió: retícula, índice, viudas, páginas en blanco, hifenación, anchos de imagen. Vos no revisás página por página, solo decidís.

ERRORES DE TXT. 

| Pág. | Texto en el PDF |
| ----- | ----- |
| 12 | “(2010 11)” (falta el guion) |
| 12 | “cada uno de ellos son partes” |
| 12 | “y por un último un anexo final” |
| 13 | “EL costo psíquico” |
| 13 | “en lo referente a la redacción la serie” (lo ubiqué en p. 13, no en p. 14 como te dije antes) |
| 16 | “cabe recordar en 1985 la Comisión” (falta “que”) |
| 16 | “Punto Final (1) , Obediencia” (espacio antes de la coma) |
| 16 | “Luis Ángel Córdoba (juez)” (la aclaración está solo en uno de tres nombres) |
| 320 | “Delincuentes (art. )” (número de artículo vacío) |

