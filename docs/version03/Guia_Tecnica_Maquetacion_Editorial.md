**GUÍA TÉCNICA DE MAQUETACIÓN, DIAGRAMACIÓN Y PREPRENTA EDITORIAL**

*Manual doctrinal y fundamentos técnicos para proyectos editoriales de imprenta (300+ páginas)*

**1\. La Grilla Base y la Retícula Maestra**

La retícula base (o rejilla de líneas de base) es el esqueleto invisible que alinea verticalmente el texto de todas las páginas de un libro. Garantiza que las líneas de texto en páginas opuestas (frente y vuelta) coincidan exactamente a la misma altura, evitando la traslucidez y la desalineación visual.

| Doctrina Tipográfica \#1Principios fundamentales de la retícula:• Modulación vertical: La distancia entre líneas de la grilla base debe coincidir exactamente con el interlineado del cuerpo de texto principal (ej. 10 pt cuerpo / 14 pt interlineado \= grilla a 14 pt).• Ajuste de párrafos: Todo el texto corrido debe tener activada la opción 'Alinear con la cuadrícula de líneas de base'.• Jerarquía proporcional: Los títulos, subtítulos y notas al pie deben ser múltiplos o submúltiplos del interlineado base para no romper la alineación en páginas contiguas. |
| :---- |

**2\. Tipografías en Preprenta: Vectores vs. Rasters**

Para que un archivo sea procesado correctamente por los RIP (Raster Image Processors) de una imprenta comercial o CTP (Computer to Plate), el texto debe estar compuesto por tipografías vectoriales verdaderas (TrueType u OpenType) e incrustarse al 100% dentro del PDF.

**El peligro de las fuentes Type 3**

Las fuentes Type 3 son tipografías generadas dinámicamente mediante código PostScript (frecuentes en compilaciones de código o agentes de IA no optimizados). Carecen de hints tipográficos, no escalan limpiamente y suelen ser interpretadas como imágenes bitmap a baja resolución o directamente rechazadas por las filmadoras de placas.

**Incrustación (Embebido) de Tipografías**

Si una fuente como Helvetica o Times New Roman no está incrustada en el PDF, el sistema de preprenta la reemplazará automáticamente por una fuente genérica del sistema del taller (ej. Arial o Courier), desestructurando el interlineado, los saltos de página y el flujo de las 322 páginas del libro.

**3\. Diagramación: Anclaje de Imágenes y Flujo de Texto**

En libros densos que combinan texto narrativo e imágenes/figuras, la colocación suelta o 'flotante' de elementos gráficos genera desajustes en cascada a lo largo de la obra.

| Doctrina de Diagramación \#2Reglas de oro para la diagramación de imágenes:• Anclaje a párrafo: Toda imagen debe estar anclada a una posición fija dentro del flujo de texto o estar ceñida a un marco de retícula estricto.• Coherencia de sangrías: El primer párrafo de cada capítulo o sección va SIN sangría. Los párrafos subsecuentes deben llevar sangría de primera línea uniforme (entre 3 mm y 5 mm). Nunca deben convivir párrafos con y sin sangría de forma aleatoria en la misma página.• Control de viudas y huérfanas: Queda prohibido dejar líneas sueltas al inicio o final de página. Las últimas líneas de párrafo deben cubrir al menos el 35% del ancho de la caja tipográfica. |
| :---- |

**4\. Especificaciones Técnicas para Imprenta (Preprenta)**

Un PDF destinado a impresión industrial debe cumplir con estándares rígidos de geometría y salida de color:

**A. Sangrado (Bleed) y Demasía**

Si una página mide A5 (148 x 210 mm) y contiene imágenes o fondos que llegan hasta el borde del papel, la página debe configurarse con 3 mm de sangrado por cada lado sangrado (tamaño final con sangrado: 154 x 216 mm). Esto evita filamentos blancos involuntarios tras la guillotina.

**B. Norma PDF/X (PDF/X-1a o PDF/X-4)**

Los archivos para imprenta NO deben exportarse como PDF de pantalla o PDF estándar de oficina. Deben cumplir con la norma ISO PDF/X-1a:2001 o PDF/X-4, las cuales garantizan:

1\. Conversión de todas las imágenes al espacio de color CMYK (eliminando RGB).  
2\. Incrustación obligatoria del 100% de las tipografías utilizadas.  
3\. Acoplamiento de transparencias y definición explícita de las cajas de corte (TrimBox y BleedBox).  
4\. Resolución mínima de imágenes a 300 DPI en escala 1:1.

**5\. Lista de Control (Checklist) para la Reunión**

| Parámetro Técnico | Estado Requerido | Consecuencia de Rechazo |
| :---- | :---- | :---- |
| Grilla base / Retícula | Texto alineado a cuadrícula de interlineado fijo | Texto desincronizado entre frente y vuelta |
| Tipografías | TrueType/OpenType incrustadas al 100% (Sin Type 3\) | Pixelado, texto corrupto o reemplazo automático |
| Sangrado (Bleed) | 3 mm de demasía en bordes con imágenes al corte | Filos blancos indeseados en el refilado final |
| Perfil de exportación | PDF/X-1a o PDF/X-4 estricto para imprenta | Errores de separación de color y rechazo en CTP |
| Imágenes y Anclajes | Ancladas a caja tipográfica a 300 DPI CMYK | Elementos flotando, solapados o desalineados |

