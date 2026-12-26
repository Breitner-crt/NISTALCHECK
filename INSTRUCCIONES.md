# Sistema de Fotografías — Mapeo de Cimentaciones

Aplicación web (PC y móvil) para el levantamiento fotográfico de cimentaciones, con almacenamiento en **Google Sheets** y fotografías en **Google Drive**.

---

## 1. Estructura requerida en Google Sheets

El archivo debe tener **4 hojas** con estos nombres exactos y estos encabezados en la **fila 1**:

### Hoja `Usuarios`
| A | B | C | D |
|---|---|---|---|
| usuario | id | nombre | rol |
| breiner | U001 | Breiner | user |
| jefe | U002 | Jefe de Obra | admin |

- `rol` acepta: `user`, `admin` o `boss` (no distingue mayúsculas/minúsculas).
- El login es **solo con el nombre de usuario** (sin contraseña).

### Hoja `Sitios`
| A | B | C | D | E | F | G | H |
|---|---|---|---|---|---|---|---|
| id | fecha | supervisor | cuadrilla | cimentacion | estructura | lugar | usuario |

- `usuario` (columna **H**) guarda **quién creó el sitio**. Es la base de los permisos:
  cada operador solo ve y administra sus propios sitios.
- La aplicación la llena automáticamente. Si agregas filas a mano, puedes dejarla vacía:
  el sitio se considerará "sin dueño" y seguirá visible hasta que alguien lo trabaje
  (al guardar su checklist, ese usuario queda registrado como dueño).
- Para los sitios creados **antes** de esta versión, el dueño se deduce del usuario
  que aparece en la hoja `Checklist`.

### Hoja `Checklist`
| A | B | C | D |
|---|---|---|---|
| siteId | fecha | usuario | data |

> `data` es un JSON con el estado de cada ítem, observaciones y URLs de las fotos en Drive.

### Hoja `Review_Jefe`
| A | B | C | D | E | F |
|---|---|---|---|---|---|
| siteId | fecha | usuario | num_fotos | estado | observaciones |

---

## 2. Desplegar el backend (`Code.gs`)

1. Abre [script.google.com](https://script.google.com) y crea un proyecto.
2. Pega el contenido de `Code.gs` de este proyecto.
3. Ejecuta una vez la función **`autorizarDrive`** desde el editor y acepta los permisos
   (necesario para guardar las fotos en Drive).
4. **Implementar → Nueva implementación**:
   - Tipo: **Aplicación web**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier persona**
5. Copia la URL que termina en `/exec`.

> ⚠️ Cada vez que modifiques `Code.gs` debes crear una **Nueva versión** en
> *Implementar → Gestionar implementaciones → ✏️ → Versión: Nueva versión*.
> Si no, la web seguirá usando el código anterior.

---

## 3. Configurar la aplicación web

### 3.1 Configuración única (recomendado)

Edita el archivo **`config.js`** una sola vez:

```js
window.APP_CONFIG = {
  apiUrl: "https://script.google.com/macros/s/XXXXXXXX/exec",
  sheetId: "TU_SHEET_ID",
  driveFolderId: ""   // opcional
};
```

Con esto, **cualquier dispositivo nuevo** (PC, tablet, móvil) que abra la app queda
configurado automáticamente: no hay que escribir la URL ni el Sheet ID.

### 3.2 Abrir la aplicación

1. Inicia el servidor local en la carpeta del proyecto:
   ```bash
   python -m http.server 8000
   ```
2. Abre `http://localhost:8000/index.html`.
3. Inicia sesión directamente con tu usuario.

> **Prioridad de configuración:** parámetros de la URL → anulación guardada en el equipo
> → `config.js` → valores antiguos. Es decir, **`config.js` manda**: si cambias la URL del
> despliegue allí, todos los equipos la toman solos al recargar, aunque tuvieran otra guardada.
> Para que un equipo concreto deje de seguir `config.js`, usa *Configurar conexión* (`?config=1`)
> y guarda sus valores; para volver a `config.js`, pulsa **"Restablecer valores por defecto"**.

### 3.3 Configurar un dispositivo manualmente (opcional)

> **Oculto para los usuarios.** Ni el enlace **"Configurar conexión"** del login ni el botón
> **"Conexión"** de la barra superior se muestran a los roles `user`, `admin` o `boss`.
> Solo aparecen al abrir la app con **`?config=1`** (uso del administrador técnico):
> `http://localhost:8000/index.html?config=1`
> (El enlace del login también se muestra automáticamente si falta la URL o el Sheet ID.)

En esa pantalla de configuración:
- **URL de Apps Script**: la URL `/exec` del paso 2.
- **Sheet ID**: la parte entre `/d/` y `/edit` en la URL de tu Google Sheet.
- **Carpeta de Drive (opcional)**: vacío = `Fotos_Cimentaciones/<ID del sitio>/`.

Lo guardado allí aplica **solo a ese dispositivo**.

### 3.4 Enlaces con configuración embebida (para QR)

También puedes compartir un enlace que configure el equipo automáticamente:

```
http://TU_SERVIDOR:8000/index.html?url=https://script.google.com/macros/s/XXXX/exec&sheet=TU_SHEET_ID
```

Los parámetros `url`, `sheet` y `folder` se guardan en el dispositivo al abrir el enlace.

---

## 4. Módulos según el rol

### `user` (operador de campo)
- **Solo ve sus propios sitios**: los que él creó (columna H de `Sitios`) o, en sitios
  antiguos, los que él trabajó en el `Checklist`.
- No puede editar, eliminar ni guardar checklist de sitios de otro operador.
- **Sitios**: crear, editar y eliminar sitios (ID, fecha, lugar, supervisor, cuadrilla,
  tipo de cimentación y tipo de estructura).
- **Levantamiento**: selecciona un sitio y completa el checklist del PDF:
  1. Pre-ejecución (SOW 6)
  2. Seguridad (SOW 7)
  3. Excavación y restauración (SOW 8)
  4. Refuerzo (SOW 8.3 y 10)
  5. Según el tipo de cimentación (SOW 9): pilotes, caissons, zapatas, anclajes
  6. Estructuras arriostradas (SOW 11)
  7. Condiciones no concluyentes (SOW 14)
  8. Mediciones extras

  Cada ítem muestra una tarjeta ordenada con:
  - Marcar **"Fotografía tomada"**.
  - Iconos de acción en **filas de cuadros**: **📷 1/2/3**, que sirven tanto
    para **tomar una foto** como para **elegir un archivo del dispositivo**
    (foto, video o PDF). Cada fila muestra siempre **📷**, **👁 Ver** y
    **⬇️ Descargar**; cuando el slot aún no tiene foto, Ver y Descargar aparecen
    deshabilitados en su cuadro. No hay un icono aparte de subir archivo.
  - Los **archivos adjuntos** (video, PDF o JPG elegido como archivo) aparecen en
    la misma fila de iconos, cada uno con **👁 Ver**, **⬇️ Descargar** y **✕**.
  - Si eliges una **imagen** (cámara o galería), se comprime, se le pone la
    marca de agua y se sube como fotografía del slot correspondiente. Si eliges
    un **video o PDF**, se adjunta tal cual al ítem (máx. 3 archivos, 25 MB cada
    uno).
  - Todo el contenido de la tarjeta está **alineado a la izquierda**.
  - Las fotos se suben a Drive y se guardan automáticamente en la hoja
    `Checklist`. Cada foto descargada desde **⬇️** es el JPG con marca de agua;
    los archivos adjuntos se descargan tal cual (sin abrir el menú de compartir).
  - **👁 Ver** abre un visor integrado que sirve para fotos, JPG, video y PDF.
    Incluye un botón **Abrir en Drive** como respaldo.
  - **Escribir una observación**.
  - Barra de avance global y contador por sección.

  > El mismo icono **📷** permite tomar fotos o seleccionar archivos para subir.
  > Los adjuntos aceptan video, PDF o JPG, máximo **3 archivos por ítem** y
  > **25 MB cada uno**. El botón **✕** de cada adjunto lo quita del checklist,
  > pero **no lo borra de Drive**.

### `admin` / `boss` (jefe)
- **Ven todos los sitios**, sin importar quién los creó.
- **Reporte de Sitios**: tarjetas con todos los sitios, búsqueda y filtro por estado,
  estadísticas (total, con levantamiento, aprobados, pendientes).
- **Ver Reporte**: detalle del levantamiento, botones **👁 Ver** para fotos y
  archivos adjuntos (video, PDF o JPG) en el visor integrado y **dictamen**
  (Pendiente / Aprobado / Rechazado) con observaciones.

### Reporte PDF (ambos roles)
- En **Sitios** (`user`) y en **Reporte de Sitios** (`admin` / `boss`) hay un botón
  **🖨️ PDF**. Abre el diálogo del navegador; elige **Guardar como PDF** en A4.
- Incluye datos del sitio, resumen, checklist y dictamen.
- En el resumen se cuentan las fotografías y los archivos adjuntos. En la tabla del
  checklist aparecen los nombres de los archivos adjuntos como enlaces.
- Al final se agrega un **Anexo Fotográfico** agrupado por sección e ítem:
  - **3 fotos:** ~58 × 43 mm cada una.
  - **2 fotos:** ~89 × 67 mm cada una.
  - **1 foto:** hasta 100 × 75 mm.
  - Se respeta la proporción original (sin recortes).
- Para que las miniaturas se impriman, la carpeta de Drive debe estar compartida como
  **"Cualquiera con el enlace"**. Si no, se mostrará "Foto no disponible".

---

## 5. Rendimiento y fotografías

- Las imágenes se comprimen en el navegador (máx. 1600 px, JPEG 0.8) antes de subirlas.
- **Marca de agua automática**: cada foto nueva lleva en la esquina inferior derecha
  la **fecha y hora** (`dd/mm/aaaa HH:MM`, hora de Guatemala), el **nombre del lugar**
  (ciudad/departamento) y las **coordenadas GPS** (`latitud, longitud`). Queda grabada
  dentro del JPG y aparece también en el PDF.
  - El nombre del lugar se obtiene con geocodificación inversa gratuita
    (BigDataCloud y Nominatim/OpenStreetMap, consultados en paralelo y combinados);
    no requiere configurar API keys. Se arma por niveles: colonia/barrio, zona,
    **municipio** y departamento (ej. `Barrio Gerona, Zona 1, Ciudad de Guatemala,
    Departamento de Guatemala`). El municipio se incluye siempre que el servicio
    lo conozca, aunque el otro servicio solo devuelva el departamento.
  - La marca de agua ocupa como máximo el **30 % del ancho** de la foto. Si el
    nombre del lugar supera ese ancho, se divide automáticamente en **2 líneas
    balanceadas** (preferentemente por las comas) y, si aun así no cabe, se reduce
    la fuente proporcionalmente.
  - El navegador pide permiso de ubicación la primera vez. Si el usuario lo niega o
    el GPS no responde, la foto se sube igual con solo fecha y hora. Si falla el
    servicio de nombres, se muestran fecha/hora y coordenadas.
  - Solo aplica a fotos nuevas; las ya subidas no se modifican.
  - La ubicación requiere HTTPS (Vercel lo cumple) y funciona mejor al aire libre.
- **Descargar fotos al celular**: cada foto tiene el icono **⬇️**, que descarga
  directamente el JPG con marca de agua al teléfono (en Android suele quedar en
  *Descargas*; en iPhone en *Archivos → Descargas*). La galería del teléfono suele
  mostrar las imágenes de *Descargas* en un álbum llamado "Descargas" / "Downloads".
  - Las fotos recién subidas se guardan en memoria (con marca de agua) para este
    botón. Las fotos ya existentes se traen de Drive mediante la acción
    `get_photo_data` de `Code.gs`, por lo que necesitas haber pegado el `Code.gs`
    actualizado y creado una **Nueva versión** del despliegue.
  - Limitación del navegador: una página web no puede escribir de forma silenciosa
    en la Galería/Fotos del teléfono; el archivo se descarga al almacenamiento. Para
    guardar automáticamente en la galería haría falta una app nativa instalada.
- **Visor (👁 Ver)**: funciona para cualquier archivo del ítem (foto, JPG, video o
  PDF). En el checklist y en el detalle del reporte, el botón **👁 Ver** abre un
  visor integrado; si el archivo no se puede previsualizar, ofrece **Abrir en
  Drive**. Para videos y PDF conviene que la carpeta de Drive esté compartida como
  **"Cualquiera con el enlace"**; si no, el visor usa el respaldo de Drive.
- **Archivos adjuntos (video, PDF o JPG)**: se eligen desde el mismo icono
  **📷** de cada ítem (no hay botón aparte de subir archivos):
  - Acepta video (`mp4`, `mov`, etc.), PDF y fotos/JPG. Las imágenes se procesan
    como fotografías con marca de agua; los videos y PDF se adjuntan sin cambios.
  - Máximo **3 archivos por ítem** y **25 MB por archivo**. Los videos muy largos
    pueden superar el límite; se recomienda subir clips cortos.
  - Se guardan en la misma carpeta de Drive del sitio (usando la acción existente
    `upload_photo`) y su enlace queda en el checklist, por lo que persisten al
    recargar y se ven en el reporte y en el PDF.
  - Cada adjunto muestra **👁 Ver**, **⬇️ Descargar** y **✕**. **✕** quita el enlace
    del checklist, pero **no borra el archivo de Drive** (se puede borrar
    manualmente desde Drive si se desea). **⬇️** descarga el archivo original a
    través de Apps Script; si el despliegue aún no tiene la versión actualizada de
    `get_photo_data`, se abre la descarga directa de Drive como respaldo.
  - Los archivos adjuntos no llevan marca de agua ni se comprimen; se suben tal cual.
- Cada subida guarda la URL pública en la hoja `Checklist`, por lo que las fotos
  siguen visibles al recargar o desde otro dispositivo.
- Se recomienda conexión estable; en campo conviene subir las fotos al final de cada ítem.

---

## 6. Problemas comunes

| Síntoma | Solución |
|---|---|
| `Failed to fetch` / CORS | Verifica que el despliegue tenga acceso **Cualquier persona** y que uses la URL `/exec`. |
| "Respuesta no-JSON del servidor" | Crea una **Nueva versión** del despliegue tras editar `Code.gs`; o falta autorizar Drive. |
| No aparecen los sitios | Revisa que la hoja `Sitios` tenga los 7 encabezados obligatorios (A–G) y, si usas permisos, la columna H `usuario`. |
| No puedo iniciar sesión | El usuario debe existir en la columna A de `Usuarios` (no el encabezado). |
| Las fotos no suben | Ejecuta `autorizarDrive()` desde el editor de Apps Script y acepta permisos. |
| "Guardar"/"Descargar" falla en fotos ya existentes | Pega el `Code.gs` actualizado y crea una **Nueva versión** del despliegue (acción `get_photo_data`). |
| El visor o la descarga de un video/PDF no funcionan | Pega el `Code.gs` actualizado y crea una **Nueva versión**; sin eso el visor usa el respaldo de Drive y la carpeta debe estar compartida como "Cualquiera con el enlace". |
| La foto no aparece en la Galería/Fotos | Revisa la carpeta *Descargas* / *Archivos → Descargas* del teléfono. |
| No sube un archivo adjunto | Verifica que sea foto, video, PDF o JPG, que no supere 25 MB y que no haya más de 3 archivos en ese ítem. |
| El archivo adjunto no aparece en el PDF | El PDF muestra el nombre como enlace en la tabla del checklist; el archivo completo está en Drive. |
| El menú aparece vacío | El rol del usuario debe ser `user`, `admin` o `boss`. |

---

**Basado en:** *Checklist_Fotografías_Mapeo_Cimentaciones* (SOW secciones 6–14).
