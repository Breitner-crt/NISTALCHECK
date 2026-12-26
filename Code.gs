/* ================================================
   SISTEMA DE FOTOGRAFÍAS - MAPEO CIMENTACIONES
   Google Apps Script backend - Versión Estable
   ================================================ */

/* ====== CONFIGURACIÓN DIRECTA (opcional) ======
   Si el navegador no envía el sheetId, se usan estos valores.
   Así el backend funciona aunque config.js falte o esté vacío. */
var DEFAULT_SHEET_ID = "15TTkPWuApP7tGiv1qrLdjb91lFhpAHQdPZ3rai7iQ-Q";
var DEFAULT_DRIVE_FOLDER_ID = ""; // vacío = crea "Fotos_Cimentaciones/<Sitio>"

function createCorsResponse(output) {
  return ContentService.createTextOutput(JSON.stringify(output))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSpreadsheet(sheetId) {
  var ss = SpreadsheetApp.openByKey(sheetId);
  if (!ss) throw new Error("No se pudo abrir la hoja con el ID proporcionado.");
  return ss;
}

function doPost(e) {
  try {
    var params = JSON.parse(e.postData.contents);
    var action = params.action;
    var user = params.user || "";
    var payload = params.payload || {};
    var sheetId = payload.sheetId || DEFAULT_SHEET_ID;

    switch(action) {
      case "login": return loginUser(user, sheetId, payload);
      case "get_sites": return getSites(getSpreadsheet(sheetId), user, sheetId);
      case "save_site": return saveSite(getSpreadsheet(sheetId), payload);
      case "update_site": return updateSiteSecure(getSpreadsheet(sheetId), payload, user, sheetId);
      case "delete_site": return deleteSiteSecure(getSpreadsheet(sheetId), payload, user, sheetId);
      case "get_checklist": return getChecklistSecure(getSpreadsheet(sheetId), payload, user, sheetId);
      case "save_checklist": return saveChecklistSecure(getSpreadsheet(sheetId), payload, user, sheetId);
      case "get_review": return getReviewSecure(getSpreadsheet(sheetId), payload, user, sheetId);
      case "get_all_reports": return getAllReports(getSpreadsheet(sheetId), user, sheetId);
      case "save_review": return saveReviewSecure(getSpreadsheet(sheetId), payload, user, sheetId);
      case "upload_photo": return uploadPhoto(payload);
      case "get_photo_data": return getPhotoData(payload);
      default: return createCorsResponse({error: "Acción desconocida: " + action});
    }
  } catch (err) {
    return createCorsResponse({error: "Error en el servidor: " + err.message});
  }
}

function doGet(e) {
  return ContentService.createTextOutput("Servidor Activo").setMimeType(ContentService.MimeType.TEXT);
}

// ============ FUNCIONES DE APOYO ============

function loadUsersList(sheetId) {
  var ss = getSpreadsheet(sheetId);
  var sheet = ss.getSheetByName("Usuarios");
  if (!sheet) throw new Error("No existe la hoja 'Usuarios'");
  var lastRow = sheet.getLastRow();
  var users = [];
  if (lastRow >= 2) {
    var numCols = Math.min(4, sheet.getLastColumn() || 4);
    var data = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
    for (var i = 0; i < data.length; i++) {
      var uname = String(data[i][0] || "").trim();
      if (!uname) continue;
      users.push({
        id: data[i][1],
        nombre: data[i][2],
        rol: data[i][3],
        usuario: uname
      });
    }
  }
  try {
    CacheService.getScriptCache().put("users_" + sheetId, JSON.stringify(users), 600);
  } catch (ignore) {}
  return { users: users, ss: ss };
}

function findUserInList(users, target) {
  var needle = String(target || "").trim().toLowerCase();
  if (!needle) return null;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].usuario || "").trim().toLowerCase() === needle) {
      return users[i];
    }
  }
  return null;
}

// ============ PERMISOS POR ROL ============
// admin y boss ven y administran todo. Los usuarios normales solo sus sitios.

function getRoleOfUser(sheetId, username) {
  var needle = String(username || "").trim().toLowerCase();
  if (!needle) return "";

  var roleKey = "role_" + sheetId + "_" + needle;
  try {
    var hit = CacheService.getScriptCache().get(roleKey);
    if (hit !== null && hit !== undefined) return hit;
  } catch (ignore) {}

  var role = "";
  try {
    var cached = CacheService.getScriptCache().get("users_" + sheetId);
    var users = cached ? JSON.parse(cached) : loadUsersList(sheetId).users;
    var u = findUserInList(users, needle);
    if (u) role = String(u.rol || "").trim().toLowerCase();
  } catch (e) {
    role = "";
  }

  // Se cachea solo cuando se encontró, para que un usuario nuevo tome efecto de inmediato
  if (role) {
    try { CacheService.getScriptCache().put(roleKey, role, 600); } catch (ignore) {}
  }
  return role;
}

function isPrivilegedRole(role) {
  role = String(role || "").trim().toLowerCase();
  // Se aceptan variantes: admin/administrador, boss/jefe
  return role.indexOf("admin") === 0 || role.indexOf("boss") === 0 || role.indexOf("jefe") === 0;
}

// Dueño de cada sitio: columna H de "Sitios" (creador). Para filas antiguas,
// se usa el usuario que guardó el checklist.
function buildSiteOwners(ss, sitesData) {
  var owners = {};
  var chkSheet = ss.getSheetByName("Checklist");
  if (chkSheet) {
    var chkLast = chkSheet.getLastRow();
    if (chkLast >= 2) {
      // Solo siteId y usuario (evita leer el JSON enorme de fotos)
      var chk = chkSheet.getRange(2, 1, chkLast - 1, 3).getValues();
      for (var i = 0; i < chk.length; i++) {
        var sid = String(chk[i][0] || "").trim();
        if (!sid) continue;
        var chkUser = String(chk[i][2] || "").trim();
        if (chkUser && !owners[sid]) owners[sid] = chkUser;
      }
    }
  }
  for (var k = 1; k < sitesData.length; k++) {
    var id = String(sitesData[k][0] || "").trim();
    if (!id) continue;
    var own = String(sitesData[k][7] || "").trim();
    if (own) owners[id] = own;
  }
  return owners;
}

// Devuelve una respuesta de error si el usuario no puede tocar el sitio, o null si sí puede.
function siteAccessError(ss, siteId, user, sheetId) {
  if (isPrivilegedRole(getRoleOfUser(sheetId, user))) return null;

  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) return null;
  var data = sheet.getDataRange().getValues();
  var target = String(siteId || "").trim();

  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() !== target) continue;
    var owners = buildSiteOwners(ss, data);
    var owner = String(owners[target] || "").trim();
    if (!owner) return null; // sitio antiguo sin dueño: se permite
    if (owner.toLowerCase() !== String(user || "").trim().toLowerCase()) {
      return createCorsResponse({error: "No tienes permiso sobre este sitio."});
    }
    return null;
  }
  return null; // no existe: que la función original responda
}

function updateSiteSecure(ss, payload, user, sheetId) {
  var err = siteAccessError(ss, payload.id, user, sheetId);
  return err ? err : updateSite(ss, payload);
}

function deleteSiteSecure(ss, payload, user, sheetId) {
  var err = siteAccessError(ss, payload.id, user, sheetId);
  return err ? err : deleteSite(ss, payload);
}

function saveChecklistSecure(ss, payload, user, sheetId) {
  var err = siteAccessError(ss, payload.siteId, user, sheetId);
  return err ? err : saveChecklist(ss, payload);
}

function getChecklistSecure(ss, payload, user, sheetId) {
  var err = siteAccessError(ss, payload.siteId, user, sheetId);
  return err ? err : getChecklist(ss, payload.siteId);
}

function getReviewSecure(ss, payload, user, sheetId) {
  var err = siteAccessError(ss, payload.siteId, user, sheetId);
  return err ? err : getReview(ss, payload.siteId);
}

// Solo admin/boss pueden dictaminar
function saveReviewSecure(ss, payload, user, sheetId) {
  if (!isPrivilegedRole(getRoleOfUser(sheetId, user))) {
    return createCorsResponse({error: "Solo un jefe (admin/boss) puede dictaminar."});
  }
  return saveReview(ss, payload);
}

function loginUser(user, sheetId, payload) {
  var found = null;
  var ss = null;
  var cacheKey = "users_" + sheetId;

  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      found = findUserInList(JSON.parse(cached), user);
    }
  } catch (ignore) {}

  // Si no está en caché (cache miss o usuario recién agregado), leer hoja Usuarios
  if (!found) {
    var loaded = loadUsersList(sheetId);
    ss = loaded.ss;
    found = findUserInList(loaded.users, user);
  }

  if (!found) {
    return createCorsResponse({success: false, error: "Usuario no encontrado"});
  }

  var res = { success: true, user: found };
  if (payload && payload.includeInitialData) {
    try {
      if (!ss) ss = getSpreadsheet(sheetId);
      var role = String(found.rol || "").toLowerCase();
      if (isPrivilegedRole(role)) {
        res.initialReports = buildAllReports(ss);
      } else if (role === "user") {
        res.initialSites = buildSites(ss, found.usuario);
      }
    } catch (ignore) {}
  }
  return createCorsResponse(res);
}

function buildSites(ss, onlyUser) {
  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) throw new Error("No existe la hoja 'Sitios'");
  var data = sheet.getDataRange().getValues();
  var owners = buildSiteOwners(ss, data);
  var filterUser = onlyUser ? String(onlyUser).trim().toLowerCase() : "";
  var sites = [];
  for (var i = 1; i < data.length; i++) {
    var id = String(data[i][0] || "").trim();
    if (!id) continue; // ignorar filas vacías
    var owner = String(owners[id] || "").trim();
    // Los sitios sin dueño (filas antiguas) se mantienen visibles para no perder acceso
    if (filterUser && owner && owner.toLowerCase() !== filterUser) continue;
    sites.push({
      id: id, fecha: data[i][1], supervisor: data[i][2],
      cuadrilla: data[i][3], cimentacion: data[i][4], estructura: data[i][5],
      lugar: data[i][6] || "", usuario: owner
    });
  }
  return sites;
}

function getSites(ss, user, sheetId) {
  var needle = String(user || "").trim();
  // Sin usuario identificado no se devuelve ningún sitio
  if (!needle) return createCorsResponse({success: true, sites: []});
  var onlyUser = isPrivilegedRole(getRoleOfUser(sheetId, needle)) ? null : needle;
  return createCorsResponse({success: true, sites: buildSites(ss, onlyUser)});
}

function saveSite(ss, payload) {
  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Sitios'"});
  // Columnas: ID(0), Fecha(1), Supervisor(2), Cuadrilla(3), Cimentacion(4), Estructura(5), Lugar(6), Usuario creador(7)
  sheet.appendRow([
    payload.id, payload.fecha, payload.supervisor, payload.cuadrilla,
    payload.cimentacion, payload.estructura, payload.lugar || "", payload.usuario || ""
  ]);
  return createCorsResponse({success: true});
}

function updateSite(ss, payload) {
  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Sitios'"});
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.id)) {
      sheet.getRange(i + 1, 1, 1, 7).setValues([[
        payload.id, payload.fecha, payload.supervisor,
        payload.cuadrilla, payload.cimentacion, payload.estructura, payload.lugar || ""
      ]]);
      return createCorsResponse({success: true});
    }
  }
  return createCorsResponse({error: "Sitio no encontrado"});
}

function deleteSite(ss, payload) {
  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Sitios'"});
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.id)) {
      sheet.deleteRow(i + 1);
      return createCorsResponse({success: true});
    }
  }
  return createCorsResponse({error: "Sitio no encontrado"});
}

function saveChecklist(ss, payload) {
  var sheet = ss.getSheetByName("Checklist");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Checklist'"});

  var data = sheet.getDataRange().getValues();
  var rowIndex = -1;

  // Buscar si ya existe una fila para este siteId
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(payload.siteId)) {
      rowIndex = i + 1; // +1 porque getValues es base 0 pero las filas de Sheet son base 1
    }
  }

  var newRow = [payload.siteId, new Date(), payload.usuario, JSON.stringify(payload.data)];

  if (rowIndex > 0) {
    // Actualizar la fila existente (la última encontrada)
    sheet.getRange(rowIndex, 1, 1, 4).setValues([newRow]);
  } else {
    // Agregar nueva fila si no existe
    sheet.appendRow(newRow);
  }

  // Si el sitio es antiguo y no tiene creador registrado, lo adopta quien lo trabaja
  try {
    if (payload.siteId && payload.usuario) {
      var siteSheet = ss.getSheetByName("Sitios");
      if (siteSheet) {
        var siteData = siteSheet.getDataRange().getValues();
        for (var s = 1; s < siteData.length; s++) {
          if (String(siteData[s][0]).trim() === String(payload.siteId).trim()) {
            if (!String(siteData[s][7] || "").trim()) {
              siteSheet.getRange(s + 1, 8).setValue(payload.usuario);
            }
            break;
          }
        }
      }
    }
  } catch (ignore) {}

  return createCorsResponse({success: true});
}

function getChecklist(ss, siteId) {
  var sheet = ss.getSheetByName("Checklist");
  if (!sheet) return createCorsResponse({success: true, items: []});
  var data = sheet.getDataRange().getValues();
  var results = [];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(siteId)) {
      var parsed = {};
      if (data[i][3]) {
        try { parsed = JSON.parse(data[i][3]); } catch (err) { parsed = {}; }
      }
      results.push({ fecha: data[i][1], usuario: data[i][2], data: parsed });
    }
  }
  return createCorsResponse({success: true, items: results});
}

function getReview(ss, siteId) {
  var sheet = ss.getSheetByName("Review_Jefe");
  if (!sheet) return createCorsResponse({success: true, items: []});
  var data = sheet.getDataRange().getValues();
  var results = [];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(siteId)) {
      results.push({ fecha: data[i][1], usuario: data[i][2], num_fotos: data[i][3], estado: data[i][4], observaciones: data[i][5] });
    }
  }
  return createCorsResponse({success: true, items: results});
}

function buildAllReports(ss) {
  var sitesSheet = ss.getSheetByName("Sitios");
  if (!sitesSheet) throw new Error("No existe la hoja 'Sitios'");
  var sitesData = sitesSheet.getDataRange().getValues();

  var chkMap = {};
  var chkSheet = ss.getSheetByName("Checklist");
  if (chkSheet) {
    var chkData = chkSheet.getDataRange().getValues();
    for (var i = 1; i < chkData.length; i++) {
      var sid = String(chkData[i][0]);
      if (!sid) continue;
      var parsed = {};
      try { parsed = chkData[i][3] ? JSON.parse(chkData[i][3]) : {}; } catch (err) { parsed = {}; }
      chkMap[sid] = { fecha: chkData[i][1], usuario: chkData[i][2], data: parsed };
    }
  }

  var revMap = {};
  var revSheet = ss.getSheetByName("Review_Jefe");
  if (revSheet) {
    var revData = revSheet.getDataRange().getValues();
    for (var j = 1; j < revData.length; j++) {
      var rSid = String(revData[j][0]);
      if (!rSid) continue;
      revMap[rSid] = {
        fecha: revData[j][1],
        usuario: revData[j][2],
        num_fotos: revData[j][3],
        estado: revData[j][4] || "pendiente",
        observaciones: revData[j][5] || ""
      };
    }
  }

  var reports = [];
  for (var k = 1; k < sitesData.length; k++) {
    var id = String(sitesData[k][0] || "");
    if (!id) continue;
    var chk = chkMap[id] || null;
    var rev = revMap[id] || null;
    reports.push({
      id: id,
      usuario: String(sitesData[k][7] || "").trim() || (chk ? String(chk.usuario || "").trim() : ""),
      fecha: sitesData[k][1],
      supervisor: sitesData[k][2],
      cuadrilla: sitesData[k][3],
      cimentacion: sitesData[k][4],
      estructura: sitesData[k][5],
      lugar: sitesData[k][6] || "",
      checklistFecha: chk ? chk.fecha : null,
      checklistUsuario: chk ? chk.usuario : "",
      checklistData: chk ? chk.data : null,
      estado: rev ? rev.estado : "pendiente",
      observaciones: rev ? rev.observaciones : "",
      reviewFecha: rev ? rev.fecha : null,
      reviewUsuario: rev ? rev.usuario : ""
    });
  }
  return reports;
}

function getAllReports(ss, user, sheetId) {
  var reports = buildAllReports(ss);
  var needle = String(user || "").trim();
  if (!needle) return createCorsResponse({success: true, reports: []});
  // Los usuarios normales solo reciben los reportes de sus propios sitios
  if (!isPrivilegedRole(getRoleOfUser(sheetId, needle))) {
    var key = needle.toLowerCase();
    reports = reports.filter(function (r) {
      var own = String(r.usuario || "").trim().toLowerCase();
      return !own || own === key;
    });
  }
  return createCorsResponse({success: true, reports: reports});
}

function saveReview(ss, payload) {
  var sheet = ss.getSheetByName("Review_Jefe");
  if (!sheet) {
    sheet = ss.insertSheet("Review_Jefe");
    sheet.appendRow(["siteId", "fecha", "usuario", "num_fotos", "estado", "observaciones"]);
  }
  sheet.appendRow([payload.siteId, new Date(), payload.usuario, payload.num_fotos, payload.estado, payload.observaciones]);
  return createCorsResponse({success: true});
}

function getOrCreateFolder(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function uploadPhoto(payload) {
  if (!payload.base64) return createCorsResponse({error: "No se recibió la imagen."});
  var folderId = payload.folderId || DEFAULT_DRIVE_FOLDER_ID;
  var rootFolder;
  if (folderId) {
    rootFolder = DriveApp.getFolderById(folderId);
  } else {
    rootFolder = getOrCreateFolder(DriveApp.getRootFolder(), "Fotos_Cimentaciones");
  }
  var siteName = payload.siteId ? String(payload.siteId) : "Sin_Sitio";
  var siteFolder = getOrCreateFolder(rootFolder, siteName);

  var bytes = Utilities.base64Decode(payload.base64);
  var mime = payload.mimeType || "image/jpeg";
  var fileName = payload.fileName || ((payload.key || "foto") + "_" + Date.now() + ".jpg");
  var blob = Utilities.newBlob(bytes, mime, fileName);
  var file = siteFolder.createFile(blob);

  return createCorsResponse({
    success: true,
    fileId: file.getId(),
    url: file.getUrl(),
    name: file.getName()
  });
}

// Devuelve el contenido de un archivo de Drive en base64 para que la app pueda
// visualizarlo o descargarlo (fotos, JPG, video o PDF) sin problemas de CORS.
function getPhotoData(payload) {
  var url = String(payload.url || "").trim();
  var fileId = String(payload.fileId || "").trim();
  if (!fileId && url) {
    var m = url.match(/\/d\/([a-zA-Z0-9_-]+)/) || url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m) fileId = m[1];
  }
  if (!fileId) return createCorsResponse({error: "Enlace de archivo inválido."});
  var file = DriveApp.getFileById(fileId);
  var blob = file.getBlob();
  var mime = blob.getContentType() || "application/octet-stream";
  var bytes = blob.getBytes();
  if (bytes.length > 26 * 1024 * 1024) {
    return createCorsResponse({error: "El archivo supera el límite de descarga (25 MB)."});
  }
  return createCorsResponse({
    success: true,
    base64: Utilities.base64Encode(bytes),
    mimeType: mime,
    name: file.getName()
  });
}

// Ejecuta esta función una sola vez desde el editor de Apps Script para autorizar lectura/escritura en Google Drive
function autorizarDrive() {
  var root = DriveApp.getRootFolder();
  var folder = getOrCreateFolder(root, "Fotos_Cimentaciones");
  Logger.log("Permiso completo de Drive autorizado. Carpeta: " + folder.getName());
}