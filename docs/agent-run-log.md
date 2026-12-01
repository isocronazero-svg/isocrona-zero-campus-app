# Ejecución autónoma · 2026-11-12 · #347

- Verificado acceso de escritura, PR #349 fusionada, #350 gobernanza abierta; normas leídas en automation/agent-governance-v1.
- Railway QA aislado: portal-v13-qa SUCCESS en c9f43b5 (06:37 UTC); no se ha modificado.
- Cambio mínimo: el endpoint autenticado de justificantes ahora incluye códigos estructurados NO_ATTACHED e INVALID_FILE en sus errores 404/422. Conserva mensajes, HTTP, autorización y cabeceras anteriores.
- Rama: fix/v13-proof-error-code-347; commit 5b630fcb29f695086db5b7a11d29efd7c3b6aee7.
- npm run check:app: NOT RUN; conector GitHub no ejecuta comandos y no hay checkout local autenticado confirmado.
- CI: pendiente de comprobar en PR; no afirmar PASS sin evidencia.
- Alcance incompleto: falta distinguir NOT_FOUND, PREVIEW_UNSUPPORTED y NETWORK_ERROR en UI y verificar PDF real/Safari con datos sintéticos.
- Riesgo: bajo, cambio aditivo en JSON de error. Rollback: revertir commit o cerrar PR. Sin cambios en producción, FIREZONE ni infraestructura.
- Consumo medido: no disponible.

## 2026-11-12 · Pruebas sintéticas de #347
- Añadidas aserciones al chequeo existente `scripts/check-course-finance.mjs` para NO_ATTACHED (404), INVALID_FILE (422), cabecera no-store y denegación 403 sin filtración de códigos de archivo.
- Commit: a6ee5ae5ce258665c2d72bdd68e7b58e62340639; misma rama y PR #357 en borrador, sin duplicar CI ni abrir otra PR.
- Prueba local `npm run check:app`: NOT RUN, sin checkout autenticado ejecutable. Consultar CI del commit antes de aprobar.
- Pendiente: validación Safari con PDF sintético y mensajes UI; no fusionar ni desplegar.

## 2026-11-14 · Reconciliación puntual #347 / PR #357
- Estado verificado: main `1332dc2c`; PR #349 cerrada, gobernanza #350 abierta; se leyeron AGENTS.md y docs/agent-operating-budget.md en automation/agent-governance-v1.
- `server/course-finance.js` actualizado en rama `fix/v13-proof-error-code-347`, commit `3936885bb778013b480ec72458a891762e73a4d9`: conserva las tres respuestas con códigos NO_ATTACHED/INVALID_FILE y recupera los cálculos netos, estados de devolución y bloqueo de cambios de pagos cancelados/devoluciones presentes en main.
- Comparación tras commit: rama 5 ahead / 1 behind de main; no se ha ejecutado merge/rebase. La PR puede seguir con conflicto: comprobar mergeability antes de solicitar revisión.
- GitHub Actions para commit nuevo: sin ejecuciones devueltas en consulta inmediata; CI NO ACREDITADO. npm run check:app y Safari: NOT RUN (sin checkout ejecutable). No se han lanzado trabajos CI manuales.
- Railway QA aislado: proyecto y servicio identificados, sin cambios ni despliegues realizados en esta ejecución.
- Riesgo: reconciliación manual limitada a un archivo, pendiente de CI y pruebas sintéticas completas. Rollback: revertir commit 3936885 en la rama de desarrollo. Siguiente paso: resolver divergencia formal de PR #357 y validar autorización, PDF y contabilidad sin datos reales.
- Producción y FIREZONE intactos. Consumo medido: no disponible.

## 2026-11-17 · Cabecera de privacidad #347
- Verificado `main` 9f60de0, PR #349 cerrada, #350 abierta; normas de gobernanza leídas en rama alternativa.
- Cambio mínimo en `server/course-finance.js`: respuesta 404 `NO_ATTACHED` incorpora `Cache-Control: private, no-store`, igual que 422 y respuesta binaria. Commit 12f72a29fef2b316bdbe9da475fcb0f54fe9c660.
- Comprobación estática del reemplazo exacto: OK. `npm run check:app`, pruebas funcionales, Safari: NOT RUN (sin checkout ejecutable). CI pendiente de evidencia; no lanzar trabajos redundantes.
- QA aislado sigue desplegado desde `feature/course-certificates-member-price` en c9f43b5: no valida el cambio.
- PR #357 sigue en borrador; no fusionar. Riesgo bajo, rollback: revertir commit 12f72a2. Siguiente paso: reconciliar rama divergente y ejecutar pruebas reales con datos sintéticos.
- Sin cambios en producción, FIREZONE ni Railway. Consumo medido: no disponible.

## 2026-12-01 · Reconciliación #357
- Base main dfa2d390; se conservan íntegros los cambios de contabilidad y concurrencia. Se trasladan únicamente códigos de error, cabecera privada y pruebas sintéticas.
- Pruebas ejecutables: NOT RUN en el momento de preparar el commit. Pendiente CI y QA Safari. Sin producción ni FIREZONE.
