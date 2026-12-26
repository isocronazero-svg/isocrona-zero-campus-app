# Generador diario de preguntas tipo test · Test Zone

Procedimiento para producir bloques diarios de preguntas IVASPE sin tocar la UI, Test en Vivo, el backend ni importar automáticamente al estado real.

## Qué se produce cada día

- **100 preguntas nuevas** repartidas en **4 CSV maestros de 25** cada uno.
- Un archivo por bloque, con nombre único y fecha: `<tema>-AAAAMMDD-NN.csv` (por ejemplo `incendios-forestales-20261226-01.csv`).
- 4 temas/categorías distintas, elegidos entre las **menos cubiertas** en `data/test-zone/ivaspe` (contar primero las preguntas por `category`; no repetir un tema si ya tiene un lote reciente).
- Valores de hoy (26/12/2026): `temaNumero` `1` = Incendios urbanos y estructurales, `2` = Incendios forestales, `3` = Riesgo químico y mercancías peligrosas, `4` = Rescate y salvamento. Es una numeración de bloque del generador, no un número oficial del temario IVASPE; `temaTitulo` lleva el subtema concreto.

## Cabecera y campos

Cabecera exacta de 13 columnas (`data/test-zone/ivaspe/README.md`):

```csv
prompt,optionA,optionB,optionC,optionD,correctIndex,part,category,difficulty,explanation,temaNumero,temaTitulo,moduleTitle
```

- `prompt`: enunciado en español, sin depender del orden de opciones.
- `optionA`..`optionD`: 4 opciones distintas; solo una es correcta.
- `correctIndex`: entero `0`–`3` (0=A, 1=B, 2=C, 3=D), repartido de forma aproximadamente uniforme y sin sesgo sistemático hacia 0. El generador baraja las posiciones por lote con semilla fija y comprueba el reparto.
- `part`: `IVASPE`; `moduleTitle`: `IVASPE`.
- `category`: nombre exacto de la categoría real existente (con tildes): `Incendios urbanos y estructurales`, `Incendios forestales`, `Riesgo químico y mercancías peligrosas` o `Rescate y salvamento`.
- `difficulty`: solo `facil`, `media` o `dificil`; el lote debe contener las tres y queda registrado el reparto.
- `explanation`: explicación breve y útil de por qué la correcta lo es y por qué falla el distractor principal. **Siempre termina con una fuente explícita** `Fuente: ...` (autor/organismo, título, edición o capítulo). No se inventan artículos, páginas ni números de norma; si no se ha podido verificar la existencia de la fuente, no se usa.
- CSV en UTF-8, sin comas sin escapar (se genera con comillas CSV), sin saltos de línea dentro de campos.
- **Opciones equilibradas:** las cuatro opciones deben ser plausibles y de longitud comparable; la correcta no debe destacar sistemáticamente por ser la más larga y se evitan absolutos del tipo «siempre», «nunca», «solo» o «solamente» en los distractores. Se mide con `longitud(correcta)` frente a la media de distractores, el recuento de correctas estrictamente más largas y el ratio máximo entre opciones.

## Fuentes consultadas y verificadas (26/12/2026)

- NWCG, *S-190 Introduction to Wildland Fire Behavior*, Module 1: Basic Concepts of Wildland Fire — `https://training.nwcg.gov/classes/S190/508Files/071231_s190_m1_508.pdf` (fichero y título confirmados por búsqueda web; la descarga directa puede bloquearse en algunos entornos).
- NWCG, *S-190 Introduction to Wildland Fire Behavior*, Module 2: Principles of Wildland Fire Behavior — `https://training.nwcg.gov/classes/S190/508Files/071231_s190_m2_508.pdf` (idem).
- NWCG, *Incident Response Pocket Guide (IRPG)*, PMS 461, enero 2025 — ficha en `https://www.nwcg.gov/publications/pms461`; edición 2025 confirmada en el catálogo GPO.
- IFSTA/FPP, *Essentials of Fire Fighting*, 7.ª ed. (2018), ISBN 9780879396572 — ficha y lista de capítulos en `https://www.ifsta.org/shop/essentials-fire-fighting-7th-edition/36777`.
- NFPA, *NFPA 1700, Guide for Structural Firefighting* — ficha en `https://www.nfpa.org/es/product/nfpa-1700-guide/p1700code`.
- NFPA, *NFPA 1006, Standard for Technical Rescue Personnel Professional Qualifications* (ed. 2021) — norma existente citada por su título y organismo; sin número de artículo inventado.
- NFPA, *NFPA 1983, Standard on Life Safety Rope and Equipment for Emergency Services* — ficha en `https://www.nfpa.org/es/product/nfpa-1983-standard/p1983code`.
- FEMA, *National US&R Response System Field Operations Guide (FOG)* — guía de campo existente; se cita por título y organismo, sin edición no verificada.
- UNECE, *ADR 2025 — Agreement concerning the International Carriage of Dangerous Goods by Road*, aplicable desde el 1/1/2025 — `https://unece.org/adr-2025-files`.
- PHMSA/Transport Canada/SCT México, *Guía de Respuesta en caso de Emergencia (ERG/GRE) 2024* — página `https://www.phmsa.dot.gov/training/hazmat/erg/emergency-response-guidebook-erg`; versión en español 2024 confirmada en el catálogo de PHMSA.
- Reglamento (CE) n.º 1272/2008 (CLP), anexos I y V — pictogramas y palabras de advertencia.
- Reglamento (UE) 2020/878, anexo II (fichas de datos de seguridad), secciones 2, 4, 8 y 10.

Las explicaciones citan el documento y capítulo/materia, no números de página ni artículos concretos que no se hayan comprobado. La revisión editorial humana debe validar la redacción y la adecuación de cada cita antes de importar.

## Duplicados

Antes de añadir un lote se normaliza el enunciado (minúsculas, sin tildes, sin signos de puntuación, espacios colapsados) y se compara con **todos los CSV reales de `data/test-zone`** (IVASPE y temario común), no solo con los de su carpeta. El script propio:

```bash
node scripts/check-test-zone-duplicate-bank.mjs
```

Comprueba además que cada archivo tiene 25 preguntas, que el importador no devuelve errores, que no hay duplicados internos y que las cuatro opciones son distintas. Se ejecuta también dentro de `npm run check:app`.

## Validación obligatoria antes del PR

```bash
npm.cmd run check:test-zone-ivaspe-csv
npm.cmd run check:test-zone-csv
npm.cmd run check:test-zone-normalizer
npm.cmd run check:app
node scripts/check-test-zone-duplicate-bank.mjs
```

`check:test-zone-ivaspe-csv` valida todos los CSV reales de `data/test-zone/ivaspe` (omite `_template.csv`). El generador no modifica el estado real: no ejecutar `import:test-zone-ivaspe` ni `import-test-zone-questions.mjs` dentro del flujo diario. Una importación posterior, si se decide, sería una acción administrativa separada y revisada.

## Flujo de trabajo

1. Leer `data/test-zone/ivaspe/README.md`, contar categorías actuales y revisar los enunciados existentes de esas categorías.
2. Elegir 4 categorías poco cubiertas y redactar 25 preguntas nuevas por categoría con fuentes verificadas.
3. Escribir los 4 CSV con el nombre fechado y única secuencia; no editar los CSV antiguos ni el estado.
4. Ejecutar las cinco validaciones anteriores y anotar conteos, reparto de dificultad e `correctIndex` en la evidencia del día.
5. Abrir PR en borrador contra `main` (por ejemplo «test-zone: 100 preguntas nuevas AAAAMMDD»), sin fusionar ni desplegar.
6. **La revisión editorial queda pendiente** hasta que una persona valide contenido, fuentes y calidad didáctica. El CI comprueba estructura, normalización y duplicados, no la veracidad editorial.

## Lote 2026-12-26

- `incendios-urbanos-estructurales-20261226-01.csv` — 25, reparto de dificultad 7 fácil / 12 media / 6 difícil; posiciones de `correctIndex` repartidas 6-7 por índice.
- `incendios-forestales-20261226-01.csv` — 25, 8/12/5; posiciones repartidas.
- `riesgo-quimico-mercancias-peligrosas-20261226-01.csv` — 25, 7/13/5; posiciones repartidas.
- `rescate-salvamento-20261226-01.csv` — 25, 7/13/5; posiciones repartidas.

Tras la revisión editorial de las opciones: correcta estrictamente más larga en **13/100** (12 empates adicionales en el máximo), longitudes medias **53,8** correcta vs **52,7** distractores, ratio máximo entre opciones **1,47** (medio 1,21) y **0/100** preguntas con absolutos en cualquiera de sus opciones. Se sustituyeron los solapes semánticos con el banco previo: ataque transitorio, pérdida de carga por fricción y diámetro de manguera (urbanos); punto de acogida de víctimas, criterio de nudo y desviación con cuerda (rescate).

Evidencia de esta ejecución: `_agentes/resultados/isocrona-preguntas-20261226.md`.
