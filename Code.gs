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

function doPost(e) {
  try {
    var params = JSON.parse(e.postData.contents);
    var action = params.action;
    var user = params.user || "";
    var payload = params.payload || {};
    var sheetId = payload.sheetId || DEFAULT_SHEET_ID;
    
    var ss = SpreadsheetApp.openByKey(sheetId);
    if (!ss) return createCorsResponse({error: "No se pudo abrir la hoja con el ID proporcionado."});
    
    switch(action) {
      case "login": return loginUser(user, ss);
      case "get_sites": return getSites(ss);
      case "save_site": return saveSite(ss, payload);
      case "update_site": return updateSite(ss, payload);
      case "delete_site": return deleteSite(ss, payload);
      case "get_checklist": return getChecklist(ss, payload.siteId);
      case "save_checklist": return saveChecklist(ss, payload);
      case "get_review": return getReview(ss, payload.siteId);
      case "get_all_reports": return getAllReports(ss);
      case "save_review": return saveReview(ss, payload);
      case "upload_photo": return uploadPhoto(payload);
      default: return createCorsResponse({error: "Acción desconocida: " + action});
    }
  } catch (e) {
    return createCorsResponse({error: "Error en el servidor: " + e.message});
  }
}

function doGet(e) {
  return ContentService.createTextOutput("Servidor Activo").setMimeType(ContentService.MimeType.TEXT);
}

// ============ FUNCIONES DE APOYO ============

function loginUser(user, ss) {
  var sheet = ss.getSheetByName("Usuarios");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Usuarios'"});
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][0]).toLowerCase() === String(user).toLowerCase()) {
      return createCorsResponse({success: true, user: {
        id: data[i][1], nombre: data[i][2], rol: data[i][3], usuario: data[i][0]
      }});
    }
  }
  return createCorsResponse({success: false, error: "Usuario no encontrado"});
}

function getSites(ss) {
  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Sitios'"});
  var data = sheet.getDataRange().getValues();
  var sites = [];
  for (var i = 1; i < data.length; i++) {
    var id = String(data[i][0] || "").trim();
    if (!id) continue; // ignorar filas vacías
    sites.push({
      id: id, fecha: data[i][1], supervisor: data[i][2],
      cuadrilla: data[i][3], cimentacion: data[i][4], estructura: data[i][5],
      lugar: data[i][6] || ""
    });
  }
  return createCorsResponse({success: true, sites: sites});
}

function saveSite(ss, payload) {
  var sheet = ss.getSheetByName("Sitios");
  if (!sheet) return createCorsResponse({error: "No existe la hoja 'Sitios'"});
  // Columnas: ID(0), Fecha(1), Supervisor(2), Cuadrilla(3), Cimentacion(4), Estructura(5), Lugar(6)
  sheet.appendRow([payload.id, payload.fecha, payload.supervisor, payload.cuadrilla, payload.cimentacion, payload.estructura, payload.lugar || ""]);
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

function getAllReports(ss) {
  var sitesSheet = ss.getSheetByName("Sitios");
  if (!sitesSheet) return createCorsResponse({error: "No existe la hoja 'Sitios'"});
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
      fecha: sitesData[k][1],
      supervisor: sitesData[k][2],
      cuadrilla: sitesData[k][3],
      cimentacion: sitesData[k][4],
      estructura: sitesData[k][5],
      checklistFecha: chk ? chk.fecha : null,
      checklistUsuario: chk ? chk.usuario : "",
      checklistData: chk ? chk.data : null,
      estado: rev ? rev.estado : "pendiente",
      observaciones: rev ? rev.observaciones : "",
      reviewFecha: rev ? rev.fecha : null,
      reviewUsuario: rev ? rev.usuario : ""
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

// Ejecuta esta función una sola vez desde el editor de Apps Script para autorizar lectura/escritura en Google Drive
function autorizarDrive() {
  var root = DriveApp.getRootFolder();
  var folder = getOrCreateFolder(root, "Fotos_Cimentaciones");
  Logger.log("Permiso completo de Drive autorizado. Carpeta: " + folder.getName());
}