var PELUNASAN_WINDOW_DAYS = 45;
var PELUNASAN_ARCHIVE_PREFIX = 'arsip_lunas_';
var PELUNASAN_MONTH_LIST_TTL = 3600;

var ID_MONTHS_SHORT_ = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
var ID_MONTH_MAP_ = {
  'jan': 1, 'januari': 1, 'january': 1,
  'feb': 2, 'peb': 2, 'februari': 2, 'pebruari': 2, 'february': 2,
  'mar': 3, 'maret': 3, 'march': 3,
  'apr': 4, 'april': 4,
  'mei': 5, 'may': 5,
  'jun': 6, 'juni': 6, 'june': 6,
  'jul': 7, 'juli': 7, 'july': 7,
  'agu': 8, 'ags': 8, 'agt': 8, 'agustus': 8, 'aug': 8, 'august': 8,
  'sep': 9, 'sept': 9, 'september': 9,
  'okt': 10, 'oct': 10, 'oktober': 10, 'october': 10,
  'nov': 11, 'nop': 11, 'november': 11, 'nopember': 11,
  'des': 12, 'dec': 12, 'desember': 12, 'december': 12
};

function pad2_(n) {
  return n < 10 ? '0' + n : String(n);
}

function getTodayIso_() {
  var tz = Session.getScriptTimeZone() || 'Asia/Jakarta';
  return Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
}

function addDaysIso_(isoDateStr, deltaDays) {
  var parts = String(isoDateStr || '').split('-');
  if (parts.length !== 3) return getTodayIso_();
  var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  d.setDate(d.getDate() + deltaDays);
  return d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());
}

function parseToIsoDate_(val) {
  if (val === null || val === undefined || val === '') return '';

  if (val instanceof Date && !isNaN(val.getTime())) {
    var tz = Session.getScriptTimeZone() || 'Asia/Jakarta';
    return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  }

  var str = String(val).trim();
  if (!str) return '';

  var isoMatch = str.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (isoMatch) {
    return isoMatch[1] + '-' + pad2_(Number(isoMatch[2])) + '-' + pad2_(Number(isoMatch[3]));
  }

  var textMatch = str.match(/^(\d{1,2})[\s\-\/]+([A-Za-z]+)[\s\-\/]+(\d{2,4})$/);
  if (textMatch) {
    var day = Number(textMatch[1]);
    var monKey = textMatch[2].toLowerCase();
    var mon = ID_MONTH_MAP_[monKey];
    var yr = Number(textMatch[3]);
    if (yr < 100) yr += 2000;
    if (mon && day >= 1 && day <= 31) {
      return yr + '-' + pad2_(mon) + '-' + pad2_(day);
    }
  }

  var dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmyMatch) {
    var dNum = Number(dmyMatch[1]);
    var mNum = Number(dmyMatch[2]);
    var yNum = Number(dmyMatch[3]);
    if (yNum < 100) yNum += 2000;
    if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
      return yNum + '-' + pad2_(mNum) + '-' + pad2_(dNum);
    }
  }

  var parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    var tz2 = Session.getScriptTimeZone() || 'Asia/Jakarta';
    return Utilities.formatDate(parsed, tz2, 'yyyy-MM-dd');
  }

  return '';
}

function formatIsoToIndo_(isoStr, fallbackRaw) {
  if (!isoStr) return String(fallbackRaw || '').trim();
  var parts = isoStr.split('-');
  if (parts.length !== 3) return String(fallbackRaw || '').trim();
  var y = Number(parts[0]);
  var m = Number(parts[1]);
  var d = Number(parts[2]);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return String(fallbackRaw || '').trim();
  return pad2_(d) + ' ' + ID_MONTHS_SHORT_[m - 1] + ' ' + y;
}

function toCleanNumber_(val) {
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }
  if (val === null || val === undefined || val === '') return 0;
  var str = String(val).trim();
  if (!str) return 0;

  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d+(,\d+)$/.test(str)) {
    str = str.replace(',', '.');
  } else {
    str = str.replace(/,/g, '');
  }

  var num = Number(str);
  return isNaN(num) ? 0 : num;
}

function makeShortHash_(str) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.MD5,
    String(str || 'v0'),
    Utilities.Charset.UTF_8
  );
  return bytesToHex_(digest).substring(0, 12);
}

function listMonthsBetweenIso_(startIso, endIso) {
  if (!startIso || !endIso || startIso > endIso) return [];
  var sParts = startIso.split('-');
  var eParts = endIso.split('-');
  var curY = Number(sParts[0]);
  var curM = Number(sParts[1]);
  var endY = Number(eParts[0]);
  var endM = Number(eParts[1]);

  var months = [];
  var guard = 0;
  while ((curY < endY || (curY === endY && curM <= endM)) && guard < 120) {
    months.push(curY + '-' + pad2_(curM));
    curM++;
    if (curM > 12) {
      curM = 1;
      curY++;
    }
    guard++;
  }
  return months;
}

function buildKontakLookupMap_(ss) {
  var map = {};

  var piutangSheet = ss.getSheetByName('Piutang');
  if (piutangSheet) {
    var pVals = piutangSheet.getDataRange().getValues();
    for (var i = 1; i < pVals.length; i++) {
      var np = String(pVals[i][0] || '').trim().toUpperCase();
      var nk = String(pVals[i][9] || '').trim();
      if (np && nk && !map[np]) {
        map[np] = nk;
      }
    }
  }

  var nopelSheet = ss.getSheetByName('Nopel');
  if (nopelSheet) {
    var nVals = nopelSheet.getDataRange().getValues();
    for (var j = 1; j < nVals.length; j++) {
      var np2 = String(nVals[j][0] || '').trim().toUpperCase();
      var nk2 = String(nVals[j][3] || '').trim();
      if (np2 && nk2 && !map[np2]) {
        map[np2] = nk2;
      }
    }
  }

  return map;
}

function normalizePelunasanFromSheetRow_(row, kontakMap) {
  var noPelanggan = String(row[0] || '').trim();
  if (!noPelanggan) return null;

  var namaPelanggan = String(row[1] || '').trim();
  var tglFakturIso  = parseToIsoDate_(row[2]);
  var term          = String(row[3] !== undefined && row[3] !== null ? row[3] : '').trim();
  var noFaktur      = String(row[4] || '').trim();
  var nilaiFaktur   = toCleanNumber_(row[5]);
  var totalDiterima = toCleanNumber_(row[6]);
  var nilaiTerima   = toCleanNumber_(row[7]);
  var diskon        = toCleanNumber_(row[8]);
  var namaBank      = String(row[9] || '').trim();
  var noCek         = String(row[10] || '').trim();
  var tglCekIso     = parseToIsoDate_(row[11]);
  var namaPenjual   = String(row[12] || '').trim();
  var noForm        = String(row[13] || '').trim();

  if (totalDiterima === 0 && (nilaiTerima !== 0 || diskon !== 0)) {
    totalDiterima = nilaiTerima + diskon;
  }

  var namaKontak = (kontakMap && kontakMap[noPelanggan.toUpperCase()]) || '';

  return {
    noPelanggan: noPelanggan,
    namaPelanggan: namaPelanggan,
    tglFaktur: formatIsoToIndo_(tglFakturIso, row[2]),
    tglFakturIso: tglFakturIso,
    term: term,
    noFaktur: noFaktur,
    nilaiFaktur: nilaiFaktur,
    totalDiterima: totalDiterima,
    nilaiTerima: nilaiTerima,
    diskon: diskon,
    namaBank: namaBank,
    noCek: noCek,
    tglCek: formatIsoToIndo_(tglCekIso, row[11]),
    tglCekIso: tglCekIso,
    namaPenjual: namaPenjual,
    noForm: noForm,
    namaKontak: namaKontak,
    source: 'sheet'
  };
}

function pickField_(obj, candidates) {
  if (!obj) return '';
  for (var i = 0; i < candidates.length; i++) {
    var k = candidates[i];
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return obj[k];
    }
  }
  return '';
}

function normalizePelunasanFromJsonObj_(rec, kontakMap) {
  if (!rec || typeof rec !== 'object') return null;

  var noPelanggan = String(pickField_(rec, [
    'No. Pelanggan', 'No Pelanggan', 'noPelanggan', 'no_pelanggan', 'NO_PELANGGAN'
  ])).trim();
  if (!noPelanggan) return null;

  var namaPelanggan = String(pickField_(rec, [
    'Nama Pelanggan', 'namaPelanggan', 'nama_pelanggan', 'NAMA_PELANGGAN'
  ])).trim();

  var rawTglFaktur = pickField_(rec, [
    'Tgl Faktur', 'Tgl. Faktur', 'tglFaktur', 'tgl_faktur', 'TGL_FAKTUR'
  ]);
  var tglFakturIso = parseToIsoDate_(rawTglFaktur);

  var termVal = pickField_(rec, ['Term', 'term', 'TERM']);
  var noFaktur = String(pickField_(rec, [
    'No. Faktur', 'No Faktur', 'noFaktur', 'no_faktur', 'NO_FAKTUR'
  ])).trim();

  var nilaiFaktur = toCleanNumber_(pickField_(rec, [
    'Nilai Faktur', 'nilaiFaktur', 'nilai_faktur', 'NILAI_FAKTUR'
  ]));
  var totalDiterima = toCleanNumber_(pickField_(rec, [
    'Total Diterima', 'totalDiterima', 'total_diterima', 'TOTAL_DITERIMA'
  ]));
  var nilaiTerima = toCleanNumber_(pickField_(rec, [
    'Nilai terima', 'Nilai Terima', 'Pembayaran', 'nilaiTerima', 'nilai_terima', 'NILAI_TERIMA'
  ]));
  var diskon = toCleanNumber_(pickField_(rec, [
    'Diskon', 'diskon', 'DISKON'
  ]));

  if (totalDiterima === 0 && (nilaiTerima !== 0 || diskon !== 0)) {
    totalDiterima = nilaiTerima + diskon;
  } else if (nilaiTerima === 0 && totalDiterima !== 0) {
    nilaiTerima = totalDiterima - diskon;
  }

  var namaBank = String(pickField_(rec, [
    'Nama Bank', 'namaBank', 'nama_bank', 'NAMA_BANK'
  ])).trim();
  var noCek = String(pickField_(rec, [
    'No Cek', 'No. Cek', 'noCek', 'no_cek', 'NO_CEK'
  ])).trim();

  var rawTglCek = pickField_(rec, [
    'Tgl Cek', 'Tgl. Cek', 'Tgl Bayar', 'tglCek', 'tgl_cek', 'TGL_CEK', 'tglBayar'
  ]);
  var tglCekIso = parseToIsoDate_(rawTglCek);

  var namaPenjual = String(pickField_(rec, [
    'Nama Penjual', 'namaPenjual', 'nama_penjual', 'NAMA_PENJUAL'
  ])).trim();
  var noForm = String(pickField_(rec, [
    'No. Form', 'No Form', 'noForm', 'no_form', 'NO_FORM'
  ])).trim();

  var namaKontak = String(pickField_(rec, [
    'Nama Kontak', 'namaKontak', 'nama_kontak', 'NAMA_KONTAK'
  ])).trim();
  if (!namaKontak && kontakMap) {
    namaKontak = kontakMap[noPelanggan.toUpperCase()] || '';
  }

  return {
    noPelanggan: noPelanggan,
    namaPelanggan: namaPelanggan,
    tglFaktur: formatIsoToIndo_(tglFakturIso, rawTglFaktur),
    tglFakturIso: tglFakturIso,
    term: String(termVal !== '' ? termVal : '0').trim(),
    noFaktur: noFaktur,
    nilaiFaktur: nilaiFaktur,
    totalDiterima: totalDiterima,
    nilaiTerima: nilaiTerima,
    diskon: diskon,
    namaBank: namaBank,
    noCek: noCek,
    tglCek: formatIsoToIndo_(tglCekIso, rawTglCek),
    tglCekIso: tglCekIso,
    namaPenjual: namaPenjual,
    noForm: noForm,
    namaKontak: namaKontak,
    source: 'archive'
  };
}

function sortPelunasanItems_(items) {
  items.sort(function(a, b) {
    var nameCmp = a.namaPelanggan.toLowerCase().localeCompare(b.namaPelanggan.toLowerCase());
    if (nameCmp !== 0) return nameCmp;

    var fCmp = a.noFaktur.localeCompare(b.noFaktur, undefined, { numeric: true, sensitivity: 'base' });
    if (fCmp !== 0) return fCmp;

    if (a.tglCekIso !== b.tglCekIso) {
      return a.tglCekIso < b.tglCekIso ? -1 : 1;
    }

    return a.noForm.localeCompare(b.noForm, undefined, { numeric: true, sensitivity: 'base' });
  });
  return items;
}

function getAvailableArchiveMonths_(folderId, forceRefresh) {
  if (!folderId) return [];
  var cache = CacheService.getScriptCache();
  var cacheKey = 'PTM_PEL_ARC_MONTHS_' + makeShortHash_(folderId);

  if (!forceRefresh) {
    var cached = cache.get(cacheKey);
    if (cached) {
      try {
        var parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {}
    }
  }

  var months = [];
  try {
    var folder = DriveApp.getFolderById(folderId);
    var files = folder.getFiles();
    var regex = /^arsip_lunas_(\d{4}-\d{2})\.json$/i;
    while (files.hasNext()) {
      var file = files.next();
      var match = file.getName().match(regex);
      if (match) {
        months.push(match[1]);
      }
    }
    months.sort();
    cache.put(cacheKey, JSON.stringify(months), PELUNASAN_MONTH_LIST_TTL);
  } catch (e) {
    return [];
  }

  return months;
}

function readArchiveMonthForUser_(folderId, ym, userConf, kontakMap, cache, forceRefresh) {
  var userMonthKey = 'PTM_PEL_ARC_' + userConf.cleanUsername + '_' + ym.replace('-', '');

  if (!forceRefresh) {
    var cachedItems = getChunkedCache_(cache, userMonthKey);
    if (Array.isArray(cachedItems)) {
      return { found: true, fromCache: true, items: cachedItems };
    }
  }

  var fileName = PELUNASAN_ARCHIVE_PREFIX + ym + '.json';
  var folder = DriveApp.getFolderById(folderId);
  var files = folder.getFilesByName(fileName);
  if (!files.hasNext()) {
    return { found: false, fromCache: false, items: [] };
  }

  var file = files.next();
  var rawText = file.getBlob().getDataAsString('UTF-8');
  if (!rawText || !rawText.trim()) {
    return { found: true, fromCache: false, items: [] };
  }

  var sanitizedText = rawText
    .replace(/:\s*NaN(\s*[,}\]])/g, ': null$1')
    .replace(/:\s*-?Infinity(\s*[,}\]])/g, ': null$1');

  var parsed = JSON.parse(sanitizedText);
  var rawList = [];
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && Array.isArray(parsed.items)) {
    rawList = parsed.items;
  } else if (parsed && Array.isArray(parsed.data)) {
    rawList = parsed.data;
  } else if (parsed && Array.isArray(parsed.records)) {
    rawList = parsed.records;
  }

  var filtered = [];
  for (var i = 0; i < rawList.length; i++) {
    var item = normalizePelunasanFromJsonObj_(rawList[i], kontakMap);
    if (!item) continue;
    if (matchUserAccessRules_(userConf, item.noPelanggan, item.namaPenjual, item.namaKontak)) {
      filtered.push(item);
    }
  }

  sortPelunasanItems_(filtered);
  setChunkedCache_(cache, userMonthKey, filtered, CACHE_TTL_SECONDS);

  return { found: true, fromCache: false, items: filtered };
}

function getPelunasanData(token, forceRefresh) {
  var session = validateSessionToken_(token);
  if (!session.valid) {
    return { success: false, authExpired: true, message: session.message };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var userConf = getUserConf_(ss, session.cleanUsername);
  if (!userConf.found) {
    return { success: false, authExpired: true, message: userConf.message };
  }
  if (!userConf.hasPelunasanAccess) {
    return {
      success: false,
      message: 'Akses Ditolak! Akun Anda belum memiliki izin membuka menu Pelunasan.'
    };
  }

  var pelSheet = ss.getSheetByName('Pelunasan');
  if (!pelSheet) {
    return { success: false, message: 'Sheet Pelunasan tidak ditemukan!' };
  }

  var rawWaktu = pelSheet.getRange('O2').getValue();
  var waktuPembaruan = formatWaktuPembaruan(rawWaktu);
  var versionHash = makeShortHash_(waktuPembaruan);

  var todayIso = getTodayIso_();
  var cutoffIso = addDaysIso_(todayIso, -PELUNASAN_WINDOW_DAYS);
  var upperIso = addDaysIso_(todayIso, PELUNASAN_WINDOW_DAYS);

  var cache = CacheService.getScriptCache();
  var cacheKey = 'PTM_PEL_V1_' + userConf.cleanUsername + '_' + versionHash;
  var isForce = Boolean(forceRefresh);

  if (isForce) {
    clearChunkedCache_(cache, cacheKey);
  }

  var availableArchiveMonths = userConf.archiveFolderId
    ? getAvailableArchiveMonths_(userConf.archiveFolderId, isForce)
    : [];

  var cachedPayload = isForce ? null : getChunkedCache_(cache, cacheKey);
  if (cachedPayload) {
    return {
      success: true,
      fromServerCache: true,
      waktuPembaruan: waktuPembaruan,
      todayIso: todayIso,
      cutoffIso: cutoffIso,
      upperIso: upperIso,
      activeMinIso: cachedPayload.activeMinIso || cutoffIso,
      activeMaxIso: cachedPayload.activeMaxIso || upperIso,
      hasArchiveDrive: Boolean(userConf.archiveFolderId),
      availableArchiveMonths: availableArchiveMonths,
      items: cachedPayload.items || []
    };
  }

  var kontakMap = (userConf.keywordsGrup2 && userConf.keywordsGrup2.length > 0)
    ? buildKontakLookupMap_(ss)
    : null;

  var allValues = pelSheet.getDataRange().getValues();
  var filteredItems = [];
  var activeMinIso = '';
  var activeMaxIso = '';

  if (allValues.length > 1) {
    for (var r = 1; r < allValues.length; r++) {
      var item = normalizePelunasanFromSheetRow_(allValues[r], kontakMap);
      if (!item) continue;

      if (matchUserAccessRules_(userConf, item.noPelanggan, item.namaPenjual, item.namaKontak)) {
        filteredItems.push(item);
        if (item.tglCekIso) {
          if (!activeMinIso || item.tglCekIso < activeMinIso) activeMinIso = item.tglCekIso;
          if (!activeMaxIso || item.tglCekIso > activeMaxIso) activeMaxIso = item.tglCekIso;
        }
      }
    }
  }

  sortPelunasanItems_(filteredItems);

  var toCache = {
    items: filteredItems,
    activeMinIso: activeMinIso || cutoffIso,
    activeMaxIso: activeMaxIso || upperIso
  };
  setChunkedCache_(cache, cacheKey, toCache, CACHE_TTL_SECONDS);

  return {
    success: true,
    fromServerCache: false,
    waktuPembaruan: waktuPembaruan,
    todayIso: todayIso,
    cutoffIso: cutoffIso,
    upperIso: upperIso,
    activeMinIso: toCache.activeMinIso,
    activeMaxIso: toCache.activeMaxIso,
    hasArchiveDrive: Boolean(userConf.archiveFolderId),
    availableArchiveMonths: availableArchiveMonths,
    items: filteredItems
  };
}

function getPelunasanArchiveRange(token, startIso, endIso, forceRefresh) {
  var session = validateSessionToken_(token);
  if (!session.valid) {
    return { success: false, authExpired: true, message: session.message };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var userConf = getUserConf_(ss, session.cleanUsername);
  if (!userConf.found) {
    return { success: false, authExpired: true, message: userConf.message };
  }
  if (!userConf.hasPelunasanAccess) {
    return {
      success: false,
      message: 'Akses Ditolak! Anda tidak memiliki izin membuka arsip Pelunasan.'
    };
  }

  if (!userConf.archiveFolderId) {
    return {
      success: true,
      hasArchiveDrive: false,
      items: [],
      loadedMonths: [],
      missingMonths: [],
      warnings: ['Folder arsip Drive (ARSIP_DRIVE_ID) belum dikonfigurasi di sheet conf.']
    };
  }

  var cleanStart = parseToIsoDate_(startIso);
  var cleanEnd = parseToIsoDate_(endIso);
  if (!cleanStart || !cleanEnd) {
    return { success: false, message: 'Rentang tanggal arsip tidak valid.' };
  }
  if (cleanStart > cleanEnd) {
    var tmp = cleanStart;
    cleanStart = cleanEnd;
    cleanEnd = tmp;
  }

  var monthsNeeded = listMonthsBetweenIso_(cleanStart, cleanEnd);
  var cache = CacheService.getScriptCache();
  var kontakMap = (userConf.keywordsGrup2 && userConf.keywordsGrup2.length > 0)
    ? buildKontakLookupMap_(ss)
    : null;
  var isForce = Boolean(forceRefresh);

  var combined = [];
  var loadedMonths = [];
  var missingMonths = [];
  var warnings = [];

  var folder = null;
  try {
    folder = DriveApp.getFolderById(userConf.archiveFolderId);
  } catch (errFolder) {
    return {
      success: false,
      message: 'Gagal membuka folder arsip Google Drive: ' + errFolder.message
    };
  }

  for (var m = 0; m < monthsNeeded.length; m++) {
    var ym = monthsNeeded[m];
    var userMonthKey = 'PTM_PEL_ARC_' + userConf.cleanUsername + '_' + ym.replace('-', '');

    var monthItems = null;
    if (!isForce) {
      monthItems = getChunkedCache_(cache, userMonthKey);
    }

    if (!Array.isArray(monthItems)) {
      var fileName = PELUNASAN_ARCHIVE_PREFIX + ym + '.json';
      var files = folder.getFilesByName(fileName);
      if (!files.hasNext()) {
        missingMonths.push(ym);
        continue;
      }

      try {
        var file = files.next();
        var rawText = file.getBlob().getDataAsString('UTF-8');
        if (!rawText || !rawText.trim()) {
          monthItems = [];
        } else {
          var sanitizedText = rawText
            .replace(/:\s*NaN(\s*[,}\]])/g, ': null$1')
            .replace(/:\s*-?Infinity(\s*[,}\]])/g, ': null$1');

          var parsed = JSON.parse(sanitizedText);
          var rawList = Array.isArray(parsed) ? parsed : (parsed.items || parsed.data || parsed.records || []);
          var filtered = [];

          for (var i = 0; i < rawList.length; i++) {
            var item = normalizePelunasanFromJsonObj_(rawList[i], kontakMap);
            if (!item) continue;
            if (matchUserAccessRules_(userConf, item.noPelanggan, item.namaPenjual, item.namaKontak)) {
              filtered.push(item);
            }
          }
          sortPelunasanItems_(filtered);
          monthItems = filtered;
          setChunkedCache_(cache, userMonthKey, monthItems, CACHE_TTL_SECONDS);
        }
      } catch (errJson) {
        warnings.push('Galat membaca arsip bulan ' + ym + ': ' + errJson.message);
        continue;
      }
    }

    loadedMonths.push(ym);
    for (var k = 0; k < monthItems.length; k++) {
      var row = monthItems[k];
      if (!row.tglCekIso || (row.tglCekIso >= cleanStart && row.tglCekIso <= cleanEnd)) {
        combined.push(row);
      }
    }
  }

  sortPelunasanItems_(combined);

  return {
    success: true,
    hasArchiveDrive: true,
    startIso: cleanStart,
    endIso: cleanEnd,
    items: combined,
    loadedMonths: loadedMonths,
    missingMonths: missingMonths,
    warnings: warnings
  };
}