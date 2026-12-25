# Registro estable de diplomas

Fecha: 25/12/2026. Decisión de Carlos para la issue #393: congelar el número de registro en la primera emisión y no renumerar los diplomas ya emitidos.

## Fuente de verdad

Cada curso guarda en su estado persistido un mapa `diplomaRegistry`:

```json
"diplomaRegistry": {
  "member-701": {
    "code": "IZ-2026-701-701",
    "registryNumber": "IZ-DIP-2026-0001"
  }
}
```

La clave es el `memberId` del alumno en ese curso. El registro lo crea y conserva únicamente el servidor (`ensureDiplomaRegistry` en `server.js`, invocado al leer y al escribir el estado). A partir de ahí:

- `listDiplomas()` devuelve el `code` y el `registryNumber` guardados, no los calcula por posición.
- El CSV de diplomas, el PDF, el DOCX, la vista HTML y la verificación pública usan esa misma lista.
- El cliente usa `course.diplomaRegistry[memberId]` para mostrar número y código; el estado de un socio solo recibe su propia entrada.
- Un guardado completo desfasado o concurrente no puede borrar, renumerar ni falsear el registro: el servidor conserva el suyo y lo fusiona con el más reciente.
- Duplicar un curso no copia el registro.

Además, el estado guarda un **archivo histórico global** `diplomaRegistryArchive` con una entrada
`courseId::memberId -> { courseId, memberId, code, registryNumber }` por cada diploma emitido, incluso
si después se borra su curso. Es la fuente de los números ya usados y actúa como lápida: al eliminar un
curso su `diplomaRegistry` desaparece con él, pero su número queda reservado para siempre y otro
alumno recibe el siguiente libre. El archivo también se protege frente a guardados completos
desfasados y escrituras concurrentes.

## Migración / backfill

Al arrancar la versión nueva (primera lectura o escritura del estado), los cursos que ya tienen `diplomaReady` pero todavía no tienen `diplomaRegistry` se migran una sola vez:

1. Se ordenan los diplomas existentes con la misma regla que usaba la versión anterior: `endDate` y nombre del alumno.
2. Se asigna a cada uno el número que la versión anterior mostraba en ese momento (`IZ-DIP-<año del fin>-<posición 1..N, cuatro dígitos>`) y su código con la fórmula vigente.
3. Se persisten ambos valores y quedan congelados.

**Límite conocido:** los números antiguos no se guardaban en ningún sitio. La migración conserva la asignación que la regla anterior producía en el momento de migrar, pero no puede demostrar que ese número fuese el que tenía un PDF impreso antes de la migración (la regla antigua podía haberlo cambiado al emitir otros diplomas). No se inventan fechas históricas de emisión ni se intenta reconstruir una numeración anterior que no existe. Si se necesita una auditoría histórica de esos PDF, habrá que contrastarla con los documentos emitidos.

## Emisiones nuevas

Una vez existe el registro del primer diploma, cada emisión nueva (automática, valoración, cierre académico o manual) recibe el siguiente número libre: se toma el mayor sufijo numérico de los registros existentes, se suma uno y se comprueba que no colisione. El prefijo de año sigue siendo el año de `endDate` del curso. Que el nuevo diploma se ordene antes o después no cambia ningún número ya asignado.

Si un registro existe pero el alumno deja de estar en `diplomaReady`, el registro no se borra ni se reutiliza su número.

## Concurrencia

`listDiplomas()` es solo de lectura: no asigna números. La asignación ocurre al finalizar una escritura,
después de fusionar el estado más reciente (`writeState` -> `ensureDiplomaRegistry`), o en la entrega
de un diploma por correo justo después de reconciliar y antes de construir el adjunto y ceder el event
loop (`beforeData` de `deliverEmailRecord`): allí se asigna y se persiste de forma atómica la reserva
en `diplomaRegistryArchive` en el mismo tick (todavía sin persistir `diplomaReady` ni el estado
académico), luego se construye el adjunto y se envía. El estado completo se confirma al volver de
SMTP. Así, mientras un envío espera la respuesta `DATA`, otra emisión ya lee el número reservado y
toma el siguiente; no se generan duplicados ni se expone elegibilidad no confirmada.

## Pruebas

`scripts/check-diploma-registry.mjs` (incluida en `npm run check:app`) comprueba:

- Emitir A, emitir B (B se ordena antes por nombre): A sigue en `IZ-DIP-2026-0001` en estado, CSV, PDF y verificación; B recibe `IZ-DIP-2026-0002`; el PDF de A es idéntico byte a byte.
- Emisiones concurrentes con SMTP retenido: A se emite y su envío queda esperando la respuesta `DATA`;
  mientras tanto B envía su valoración. A conserva `IZ-DIP-2026-0001` y B recibe `IZ-DIP-2026-0002`;
  CSV, PDF y archivo no tienen duplicados.
- Borrar un curso no libera su número: el archivo histórico conserva su registro tras el borrado y tras
  reiniciar; el siguiente alumno recibe el número siguiente y nunca reutiliza el del curso borrado.
- Migración de estado legado sin `diplomaRegistry`: se congela la asignación por índice vigente; emitir un diploma nuevo que se ordenaría primero le da el siguiente libre y no renumera a los anteriores.
- Persistencia tras reiniciar el servidor y resistencia a un `POST /api/state` desfasado que borra o falsifica registros.
- DOCX, HTML, `/api/verify/pdf`, PDF y CSV contienen el mismo número guardado; el cliente lee el
  registro del estado y escapa el valor mostrado.
- El socio solo ve su propia entrada de registro.
