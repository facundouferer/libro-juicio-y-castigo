# Juicio y Castigo en el Chaco (Vol II)

Instrucciones para cualquier agente de IA que trabaje en este proyecto. Es el único documento de este tipo: no crear `CLAUDE.md`, `GEMINI.md` ni equivalentes. Cómo está armado el proyecto se explica en `README.md`.

## Regla principal: una sola edición

El libro 3D del sitio, el PDF que se descarga (`public/descargas/`, con copia idéntica en `build/pdf/`), el EPUB y los archivos de imprenta (`build/imprenta/`: el PDF y el Draw editable) son siempre el mismo libro.

Ante **cualquier** cambio de textos, fotos, epígrafes o maqueta:

1. Cambiar la fuente, nunca un archivo generado.
2. Correr `npm run libro`, que regenera todo junto.
3. Correr `npm run build && npm run check`. El control falla si alguna edición quedó atrás.

El cambio no está terminado hasta que ese control pasa. El paso a paso, con la fuente que corresponde a cada tipo de cambio, está en la skill `actualizar-libro`: leer `.agents/skills/actualizar-libro/SKILL.md` antes de empezar.

## Cuidado

- `npm run map` (y `npm run prepare:content`, que lo incluye) vuelve a repartir las fotos y mueve algunas ya aprobadas. No correrlo sin pedido expreso.
- `draw/*.odg` se retoca a mano y queda fuera de `npm run libro`. No regenerarlo sin preguntar.

## Skills

Las skills del proyecto viven en `.agents/skills/`. Para Claude Code, cada una tiene un enlace simbólico en `.claude/skills/`; se edita siempre el original.
