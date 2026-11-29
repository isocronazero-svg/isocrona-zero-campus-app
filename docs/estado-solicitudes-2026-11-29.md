# Solicitudes de socio - 29/11/2026

Base: main c2e8252659b0671e4fa6a32f27d33014a07a03da.
Rama: codex/fix-associate-application-actions.

## Diagnostico y correccion

Desde la bandeja de portada, select-associate-application seleccionaba el ID
pero no cambiaba activeView. El detalle solo se renderiza en associates.
Reproducido en Playwright: tras Abrir solicitud no existe el detalle.
Correccion funcional de una linea: establecer activeView=associates antes
del render. Se mantienen seleccion, foco y scroll existentes.
No se cambian reglas de aprobacion, validaciones, rechazos ni endpoints.

## Regresiones

- Check de navegacion desde overview, associates y reports.
- Navegador con servidor SQLite aislado y solicitudes ficticias: abrir desde
  portada, aprobar desde detalle, rechazar desde portada y aprobar directamente.
- Escritorio, Android emulado y WebKit iPhone. No son pruebas fisicas.
- Correo desactivado y red externa bloqueada en el navegador de prueba.

Resultados finales de check:app y CI se registran en la PR antes de publicar.
No se ha aprobado, rechazado ni modificado ninguna solicitud real.
Publicacion pendiente de autorizacion; no incluye #377 ni cambios Railway.
