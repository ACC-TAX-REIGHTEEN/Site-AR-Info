var CACHE_TTL_SECONDS = 21600;
var CACHE_CHUNK_SIZE = 75000;
var TOKEN_TTL_SECONDS = 21600;
var MAX_LOGIN_ATTEMPTS = 3;
var LOCKOUT_TTL_SECONDS = 900;
var ALLOWED_PARENT_HOSTS = ['ptm.ihfandica.com', 'test.ihfandica.com'];
var DEFAULT_REDIRECT_URL = 'https://ptm.ihfandica.com';
var PASSWORD_HASH_PREFIX = 'SHA256$';

function doGet(e) {
  var tpl = HtmlService.createTemplateFromFile('Index');
  tpl.ALLOWED_HOSTS = JSON.stringify(ALLOWED_PARENT_HOSTS);
  tpl.DEFAULT_REDIRECT_URL = DEFAULT_REDIRECT_URL;
  tpl.ALLOWED_URL = DEFAULT_REDIRECT_URL;
  tpl.ALLOWED_HOST = ALLOWED_PARENT_HOSTS[0];
  return tpl
    .evaluate()
    .setTitle('Site AR - PT PRIMA TUNGGAL MANDIRI')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function setChunkedCache_(cache, baseKey, dataObj, ttlSeconds) {
  try {
    clearChunkedCache_(cache, baseKey);
    var jsonStr = JSON.stringify(dataObj);
    var totalChunks = Math.ceil(jsonStr.length / CACHE_CHUNK_SIZE);
    var chunkMap = {};

    for (var i = 0; i < totalChunks; i++) {
      var start = i * CACHE_CHUNK_SIZE;
      chunkMap[baseKey + '_c_' + i] = jsonStr.substring(start, start + CACHE_CHUNK_SIZE);
    }
    chunkMap[baseKey + '_meta'] = JSON.stringify({
      count: totalChunks,
      savedAt: Date.now()
    });

    cache.putAll(chunkMap, ttlSeconds);
    return true;
  } catch (e) {
    return false;
  }
}

function getChunkedCache_(cache, baseKey) {
  try {
    var metaRaw = cache.get(baseKey + '_meta');
    if (!metaRaw) return null;

    var meta = JSON.parse(metaRaw);
    if (!meta || !meta.count) return null;

    var keys = [];
    for (var i = 0; i < meta.count; i++) {
      keys.push(baseKey + '_c_' + i);
    }

    var chunks = cache.getAll(keys);
    var parts = [];
    for (var j = 0; j < meta.count; j++) {
      var part = chunks[keys[j]];
      if (part === undefined || part === null) return null;
      parts.push(part);
    }

    return JSON.parse(parts.join(''));
  } catch (e) {
    return null;
  }
}

function clearChunkedCache_(cache, baseKey) {
  try {
    var metaRaw = cache.get(baseKey + '_meta');
    var keysToRemove = [baseKey + '_meta'];
    if (metaRaw) {
      var meta = JSON.parse(metaRaw);
      if (meta && meta.count) {
        for (var i = 0; i < meta.count; i++) {
          keysToRemove.push(baseKey + '_c_' + i);
        }
      }
    }
    cache.removeAll(keysToRemove);
  } catch (e) {}
}

function bytesToHex_(bytes) {
  var hex = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] < 0 ? bytes[i] + 256 : bytes[i];
    var h = b.toString(16);
    hex.push(h.length === 1 ? '0' + h : h);
  }
  return hex.join('');
}

function computeSaltedHash_(salt, plainPassword) {
  var digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + ':' + String(plainPassword),
    Utilities.Charset.UTF_8
  );
  return PASSWORD_HASH_PREFIX + salt + '$' + bytesToHex_(digest);
}

function createHashedPassword_(plainPassword) {
  var salt = Utilities.getUuid().replace(/-/g, '').substring(0, 16);
  return computeSaltedHash_(salt, plainPassword);
}

function verifyPassword_(storedValue, inputPassword) {
  var stored = String(storedValue || '').trim();
  var input = String(inputPassword || '');
  if (!stored || !input) {
    return { matched: false, needsUpgrade: false };
  }

  if (stored.indexOf(PASSWORD_HASH_PREFIX) === 0) {
    var parts = stored.split('$');
    if (parts.length !== 3) return { matched: false, needsUpgrade: false };
    var salt = parts[1];
    var expected = computeSaltedHash_(salt, input);
    return { matched: constantTimeEqual_(stored, expected), needsUpgrade: false };
  }

  var isPlainMatch = constantTimeEqual_(stored, input);
  return { matched: isPlainMatch, needsUpgrade: isPlainMatch };
}

function constantTimeEqual_(a, b) {
  var strA = String(a || '');
  var strB = String(b || '');
  if (strA.length !== strB.length) return false;
  var diff = 0;
  for (var i = 0; i < strA.length; i++) {
    diff |= (strA.charCodeAt(i) ^ strB.charCodeAt(i));
  }
  return diff === 0;
}

function getLockoutCacheKey_(cleanUsername) {
  return 'PTM_LOGIN_FAIL_' + cleanUsername;
}

function checkBruteForceLock_(cache, cleanUsername) {
  var raw = cache.get(getLockoutCacheKey_(cleanUsername));
  if (!raw) return { locked: false, attempts: 0 };
  try {
    var obj = JSON.parse(raw);
    if (obj && obj.lockedUntil && Date.now() < obj.lockedUntil) {
      var remainingMin = Math.max(1, Math.ceil((obj.lockedUntil - Date.now()) / 60000));
      return { locked: true, attempts: obj.attempts || MAX_LOGIN_ATTEMPTS, remainingMin: remainingMin };
    }
    return { locked: false, attempts: (obj && obj.attempts) || 0 };
  } catch (e) {
    return { locked: false, attempts: 0 };
  }
}

function recordFailedLogin_(cache, cleanUsername) {
  var key = getLockoutCacheKey_(cleanUsername);
  var state = checkBruteForceLock_(cache, cleanUsername);
  var nextAttempts = (state.attempts || 0) + 1;
  var payload = { attempts: nextAttempts, lockedUntil: 0 };
  if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
    payload.lockedUntil = Date.now() + (LOCKOUT_TTL_SECONDS * 1000);
  }
  cache.put(key, JSON.stringify(payload), LOCKOUT_TTL_SECONDS);
  return payload;
}

function clearFailedLogin_(cache, cleanUsername) {
  try {
    cache.remove(getLockoutCacheKey_(cleanUsername));
  } catch (e) {}
}

function issueSessionToken_(cache, username) {
  var token = Utilities.getUuid();
  var now = Date.now();
  var expiresAt = now + (TOKEN_TTL_SECONDS * 1000);
  var payload = JSON.stringify({
    username: String(username || '').trim(),
    cleanUsername: String(username || '').trim().toUpperCase(),
    issuedAt: now,
    expiresAt: expiresAt
  });
  cache.put('TOKEN_' + token, payload, TOKEN_TTL_SECONDS);
  return { token: token, expiresAt: expiresAt };
}

function validateSessionToken_(token) {
  var cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return { valid: false, message: 'Sesi tidak valid. Silakan masuk kembali.' };
  }

  var cache = CacheService.getScriptCache();
  var raw = cache.get('TOKEN_' + cleanToken);
  if (!raw) {
    return { valid: false, message: 'Sesi telah kedaluwarsa. Silakan masuk kembali.' };
  }

  try {
    var parsed = JSON.parse(raw);
    if (!parsed || !parsed.cleanUsername) {
      return { valid: false, message: 'Token sesi rusak. Silakan masuk kembali.' };
    }

    var now = Date.now();
    var newExpiresAt = now + (TOKEN_TTL_SECONDS * 1000);
    parsed.lastActiveAt = now;
    parsed.expiresAt = newExpiresAt;
    cache.put('TOKEN_' + cleanToken, JSON.stringify(parsed), TOKEN_TTL_SECONDS);

    return {
      valid: true,
      username: parsed.username,
      cleanUsername: parsed.cleanUsername,
      expiresAt: newExpiresAt
    };
  } catch (e) {
    return { valid: false, message: 'Token sesi tidak dikenali. Silakan masuk kembali.' };
  }
}

function pingSession(token) {
  var session = validateSessionToken_(token);
  if (!session.valid) {
    return { success: false, authExpired: true, message: session.message };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var userConf = getUserConf_(ss, session.cleanUsername);
  if (!userConf.found) {
    return { success: false, authExpired: true, message: userConf.message };
  }

  var waktuPembaruan = '-';
  var piutangSheet = ss.getSheetByName('Piutang');
  if (piutangSheet && piutangSheet.getLastRow() > 1) {
    try {
      var pVal = piutangSheet.getRange(2, 12).getValue();
      if (pVal) waktuPembaruan = formatWaktuPembaruan(pVal);
    } catch (e) {}
  }

  return {
    success: true,
    valid: true,
    username: session.username,
    expiresAt: session.expiresAt,
    waktuPembaruan: waktuPembaruan,
    notifikasi: userConf.notifikasi || ''
  };
}

function logoutSession(token) {
  var cleanToken = String(token || '').trim();
  if (cleanToken) {
    try {
      CacheService.getScriptCache().remove('TOKEN_' + cleanToken);
    } catch (e) {}
  }
  return { success: true };
}

function checkLogin(username, password) {
  var inputUser = String(username || '').trim();
  var inputPass = String(password || '').trim();
  if (!inputUser || !inputPass) {
    return { success: false, message: 'Pengguna dan Sandi wajib diisi.' };
  }

  var cleanUser = inputUser.toUpperCase();
  var cache = CacheService.getScriptCache();
  var lockState = checkBruteForceLock_(cache, cleanUser);
  if (lockState.locked) {
    return {
      success: false,
      locked: true,
      message: 'Akun diblokir sementara karena 3x salah sandi. Coba lagi dalam ' + lockState.remainingMin + ' menit.'
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var confSheet = ss.getSheetByName('conf');
  if (!confSheet) {
    return { success: false, message: 'Sheet conf tidak ditemukan!' };
  }

  var data = confSheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var sheetUser = String(data[i][0] || '').trim();
    if (sheetUser.toUpperCase() === cleanUser) {
      var storedPass = String(data[i][1] || '').trim();
      var verify = verifyPassword_(storedPass, inputPass);

      if (verify.matched) {
        if (verify.needsUpgrade) {
          try {
            confSheet.getRange(i + 1, 2).setValue(createHashedPassword_(inputPass));
          } catch (e) {}
        }
        clearFailedLogin_(cache, cleanUser);
        var sessionData = issueSessionToken_(cache, sheetUser);
        var userConf = getUserConf_(ss, cleanUser);

        return {
          success: true,
          username: sheetUser,
          token: sessionData.token,
          expiresAt: sessionData.expiresAt,
          expiresInSec: TOKEN_TTL_SECONDS,
          notifikasi: (userConf && userConf.notifikasi) || ''
        };
      } else {
        var failRes = recordFailedLogin_(cache, cleanUser);
        var sisa = MAX_LOGIN_ATTEMPTS - failRes.attempts;
        if (sisa <= 0) {
          return {
            success: false,
            locked: true,
            message: 'Salah Pengguna atau Sandi 3x berturut-turut. Akun diblokir sementara selama 15 menit.'
          };
        }
        return {
          success: false,
          message: 'Pengguna atau Sandi salah! Sisa percobaan: ' + sisa + ' kali.'
        };
      }
    }
  }

  recordFailedLogin_(cache, cleanUser);
  return { success: false, message: 'Pengguna atau Sandi salah!' };
}

function changePassword(token, oldPassword, newPassword) {
  var session = validateSessionToken_(token);
  if (!session.valid) {
    return { success: false, authExpired: true, message: session.message };
  }

  var oldP = String(oldPassword || '').trim();
  var newP = String(newPassword || '').trim();
  if (!oldP || !newP) {
    return { success: false, message: 'Sandi lama dan sandi baru wajib diisi.' };
  }
  if (newP.length < 4) {
    return { success: false, message: 'Sandi baru minimal 4 karakter.' };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var confSheet = ss.getSheetByName('conf');
  if (!confSheet) {
    return { success: false, message: 'Sheet conf tidak ditemukan!' };
  }

  var data = confSheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var sheetUser = String(data[i][0] || '').trim();
    if (sheetUser.toUpperCase() === session.cleanUsername) {
      var storedPass = String(data[i][1] || '').trim();
      var verify = verifyPassword_(storedPass, oldP);
      if (verify.matched) {
        confSheet.getRange(i + 1, 2).setValue(createHashedPassword_(newP));
        return { success: true, message: 'Sandi berhasil diperbarui dan dienkripsi!' };
      }
      return { success: false, message: 'Sandi lama tidak cocok!' };
    }
  }

  return { success: false, message: 'Akun tidak ditemukan pada konfigurasi.' };
}

function getUserConf_(ss, cleanUsername) {
  var confSheet = ss.getSheetByName('conf');
  if (!confSheet) {
    return { found: false, message: 'Sheet conf tidak ditemukan!' };
  }

  var confData = confSheet.getDataRange().getValues();
  if (confData.length < 2) {
    return { found: false, message: 'Sheet conf kosong!' };
  }

  var headerMap = {};
  var notifikasiColIdx = -1;

  for (var c = 0; c < confData[0].length; c++) {
    var h = String(confData[0][c] || '').trim().toUpperCase();
    if (h) {
      headerMap[h] = c;
      if (h === 'NOTIFIKASI' || h === 'PENGUMUMAN' || h === 'INFO' || h === 'BROADCAST') {
        notifikasiColIdx = c;
      }
    }
  }

  var watermarkColIdx = headerMap['WATERMARK'] !== undefined ? headerMap['WATERMARK'] : -1;
  var pelunasanColIdx = headerMap['PELUNASAN'] !== undefined ? headerMap['PELUNASAN'] : -1;
  var archiveFolderColIdx = headerMap['ARSIP_DRIVE_ID'] !== undefined
    ? headerMap['ARSIP_DRIVE_ID']
    : (headerMap['FOLDER_ARSIP'] !== undefined ? headerMap['FOLDER_ARSIP'] : -1);

  var hasWatermark = true;
  if (watermarkColIdx !== -1) {
    hasWatermark = String(confData[1][watermarkColIdx] || '').trim().toUpperCase() === 'YA';
  }

  var archiveFolderId = '';
  if (archiveFolderColIdx !== -1) {
    archiveFolderId = String(confData[1][archiveFolderColIdx] || '').trim();
  }
  if (!archiveFolderId) {
    try {
      archiveFolderId = String(PropertiesService.getScriptProperties().getProperty('PELUNASAN_ARCHIVE_FOLDER_ID') || '').trim();
    } catch (e) {}
  }

  var globalNotifikasi = '';
  if (notifikasiColIdx !== -1 && confData.length > 1) {
    globalNotifikasi = String(confData[1][notifikasiColIdx] || '').trim();
  }

  var userRow = null;
  for (var i = 1; i < confData.length; i++) {
    var regUser = String(confData[i][0] || '').trim().toUpperCase();
    if (regUser === cleanUsername) {
      userRow = confData[i];
      break;
    }
  }

  if (!userRow) {
    return {
      found: false,
      message: 'Akses Ditolak! Akun tidak terdaftar atau telah dihapus dari sistem.'
    };
  }

  var userGrup1 = String(userRow[2] || '').trim();
  var userGrup2 = String(userRow[3] || '').trim();
  var userGrup3 = String(userRow[4] || '').trim();
  var userGrup4 = String(userRow[5] || '').trim();
  var userHari  = String(userRow[6] || '').trim();

  var prefixesGrup1 = userGrup1 ? userGrup1.split('|').map(function(s) { return s.trim(); }).filter(Boolean) : [];
  var keywordsGrup2 = userGrup2 ? userGrup2.split('|').map(function(s) { return s.trim().toUpperCase(); }).filter(Boolean) : [];
  var keywordsGrup3 = userGrup3 ? userGrup3.split('|').map(function(s) { return s.trim().toUpperCase(); }).filter(Boolean) : [];
  var keywordsGrup4 = userGrup4 ? userGrup4.split('|').map(function(s) { return s.trim().toUpperCase(); }).filter(Boolean) : [];

  var hasPelunasanAccess = false;
  if (pelunasanColIdx !== -1) {
    hasPelunasanAccess = String(userRow[pelunasanColIdx] || '').trim().toUpperCase() === 'YA';
  }

  var userNotifikasi = '';
  if (notifikasiColIdx !== -1 && userRow.length > notifikasiColIdx) {
    userNotifikasi = String(userRow[notifikasiColIdx] || '').trim();
  }

  var finalNotifikasi = '';
  if (globalNotifikasi && userNotifikasi && globalNotifikasi !== userNotifikasi) {
    finalNotifikasi = globalNotifikasi + ' — ' + userNotifikasi;
  } else {
    finalNotifikasi = userNotifikasi || globalNotifikasi;
  }

  return {
    found: true,
    confData: confData,
    username: String(userRow[0] || '').trim(),
    cleanUsername: cleanUsername,
    prefixesGrup1: prefixesGrup1,
    keywordsGrup2: keywordsGrup2,
    keywordsGrup3: keywordsGrup3,
    keywordsGrup4: keywordsGrup4,
    primaryDepoCode: prefixesGrup1.length > 0 ? prefixesGrup1[0] : '',
    isInv: userHari.toLowerCase() === 'inv',
    hasSummaryAccess: String(userRow[7] || '').trim().toUpperCase() === 'YA',
    hasWatchlistAccess: String(userRow[8] || '').trim().toUpperCase() === 'YA',
    userNopelPrefix: String(userRow[9] || '').trim(),
    userNopelSales: String(userRow[10] || '').trim(),
    hasNopelAccess: String(userRow[9] || '').trim() !== '',
    hasPelunasanAccess: hasPelunasanAccess,
    hasWatermark: hasWatermark,
    archiveFolderId: archiveFolderId,
    notifikasi: finalNotifikasi
  };
}

function matchUserAccessRules_(userConf, noPelanggan, namaPenjual, namaKontak) {
  var noPel = String(noPelanggan || '').trim();
  var penjualUp = String(namaPenjual || '').trim().toUpperCase();
  var kontakUp = String(namaKontak || '').trim().toUpperCase();

  var g1 = userConf.prefixesGrup1 || [];
  var matchG1 = (g1.length === 0);
  if (!matchG1) {
    for (var p = 0; p < g1.length; p++) {
      if (g1[p] && noPel.indexOf(g1[p]) === 0) {
        matchG1 = true;
        break;
      }
    }
  }
  if (!matchG1) return false;

  var g2 = userConf.keywordsGrup2 || [];
  var matchG2 = (g2.length === 0);
  if (!matchG2) {
    for (var k = 0; k < g2.length; k++) {
      if (g2[k] && kontakUp.indexOf(g2[k]) !== -1) {
        matchG2 = true;
        break;
      }
    }
  }
  if (!matchG2) return false;

  var g3 = userConf.keywordsGrup3 || [];
  var matchG3 = (g3.length === 0);
  if (!matchG3) {
    for (var m = 0; m < g3.length; m++) {
      if (g3[m] && penjualUp.indexOf(g3[m]) !== -1) {
        matchG3 = true;
        break;
      }
    }
  }
  if (!matchG3) return false;

  var g4 = userConf.keywordsGrup4 || [];
  if (g4.length > 0) {
    for (var n = 0; n < g4.length; n++) {
      if (g4[n] && penjualUp.indexOf(g4[n]) !== -1) {
        return false;
      }
    }
  }

  return true;
}

function formatWaktuPembaruan(val) {
  if (!val) return '-';
  if (val instanceof Date) {
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
    var hh = ('0' + val.getHours()).slice(-2);
    var mm = ('0' + val.getMinutes()).slice(-2);
    return val.getDate() + ' ' + months[val.getMonth()] + ' ' + val.getFullYear() + ' - ' + hh + '.' + mm;
  }
  return String(val);
}

function formatDate(val) {
  if (!val) return '';
  if (val instanceof Date) {
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
    return val.getDate() + ' ' + months[val.getMonth()] + ' ' + val.getFullYear();
  }
  return String(val);
}

function getARData(token, forceRefresh) {
  var session = validateSessionToken_(token);
  if (!session.valid) {
    return { success: false, authExpired: true, message: session.message };
  }

  var cleanUsername = session.cleanUsername;
  var isForce = Boolean(forceRefresh);

  var cache = CacheService.getScriptCache();
  var arCacheKey = 'PTM_AR_V3_' + cleanUsername;
  var nopelCacheKey = 'PTM_NOPEL_V3_' + cleanUsername;

  if (isForce) {
    clearChunkedCache_(cache, arCacheKey);
    clearChunkedCache_(cache, nopelCacheKey);
  }

  var cachedAR = isForce ? null : getChunkedCache_(cache, arCacheKey);
  if (cachedAR) {
    var cachedNopel = null;
    if (cachedAR.hasNopelAccess) {
      cachedNopel = getChunkedCache_(cache, nopelCacheKey);
      if (!cachedNopel && typeof buildNopelPayload_ === 'function') {
        var ssFallback = SpreadsheetApp.getActiveSpreadsheet();
        var nopelFresh = buildNopelPayload_(ssFallback, cachedAR._nopelPrefix || '', cachedAR._nopelSales || '');
        if (nopelFresh && nopelFresh.success) {
          cachedNopel = {
            items: nopelFresh.items || [],
            waktuPembaruan: nopelFresh.waktuPembaruan || '-'
          };
          setChunkedCache_(cache, nopelCacheKey, cachedNopel, CACHE_TTL_SECONDS);
        }
      }
    }

    var liveWatchlist = [];
    if (cachedAR.hasWatchlistAccess && typeof getUserWatchlistFromCloud === 'function') {
      liveWatchlist = getUserWatchlistFromCloud(cleanUsername);
    }

    return {
      success: true,
      fromServerCache: true,
      username: session.username,
      expiresAt: session.expiresAt,
      items: cachedAR.items || [],
      bankOptions: cachedAR.bankOptions || [],
      isInv: cachedAR.isInv || false,
      hasSummaryAccess: cachedAR.hasSummaryAccess || false,
      hasWatchlistAccess: cachedAR.hasWatchlistAccess || false,
      hasNopelAccess: cachedAR.hasNopelAccess || false,
      hasPelunasanAccess: cachedAR.hasPelunasanAccess || false,
      hasWatermark: cachedAR.hasWatermark || false,
      cloudWatchlist: liveWatchlist,
      waktuPembaruan: cachedAR.waktuPembaruan || '-',
      notifikasi: cachedAR.notifikasi || '',
      nopelItems: cachedNopel ? (cachedNopel.items || []) : [],
      nopelWaktuPembaruan: cachedNopel ? (cachedNopel.waktuPembaruan || '-') : '-'
    };
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var userConf = getUserConf_(ss, cleanUsername);
  if (!userConf.found) {
    return { success: false, authExpired: true, message: userConf.message };
  }

  var piutangSheet = ss.getSheetByName('Piutang');
  if (!piutangSheet) {
    return { success: false, message: 'Sheet Piutang tidak ditemukan!' };
  }

  var today = new Date();
  today.setHours(0, 0, 0, 0);

  var piutangValues = piutangSheet.getDataRange().getValues();
  var filteredRows = [];
  var waktuPembaruan = '-';

  if (piutangValues.length > 1) {
    if (piutangValues[1].length > 11) {
      waktuPembaruan = formatWaktuPembaruan(piutangValues[1][11]);
    }

    var rawRows = piutangValues.slice(1);
    for (var r = 0; r < rawRows.length; r++) {
      var row = rawRows[r];
      var noPelanggan = String(row[0] || '').trim();
      var namaPenjual = String(row[8] || '').trim();
      var namaKontak  = String(row[9] || '').trim();

      if (matchUserAccessRules_(userConf, noPelanggan, namaPenjual, namaKontak)) {
        var rawUmurJt = String(row[6] || '');
        var parsedUmurJtNum = parseInt(rawUmurJt.replace(/[^0-9-]/g, ''), 10) || 0;

        var tglFakturRaw = row[2];
        var tglFakturDate = null;
        if (tglFakturRaw instanceof Date) {
          tglFakturDate = new Date(tglFakturRaw.getTime());
        } else if (typeof tglFakturRaw === 'string' && tglFakturRaw.trim() !== '') {
          tglFakturDate = new Date(tglFakturRaw);
        }

        var umurFakturDays = 0;
        var hasValidTglFaktur = false;
        if (tglFakturDate && !isNaN(tglFakturDate.getTime())) {
          tglFakturDate.setHours(0, 0, 0, 0);
          var diffTime = today.getTime() - tglFakturDate.getTime();
          umurFakturDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
          hasValidTglFaktur = true;
        }

        var umurJtDisplay = rawUmurJt;
        if (userConf.isInv && hasValidTglFaktur) {
          umurJtDisplay = umurFakturDays + ' hari';
        }

        filteredRows.push({
          noPelanggan: noPelanggan,
          noFaktur: String(row[1] || ''),
          tglFaktur: formatDate(row[2]),
          jatuhTempo: formatDate(row[3]),
          nilaiFaktur: Number(row[4]) || 0,
          sisaPiutang: Number(row[5]) || 0,
          umurJt: umurJtDisplay,
          umurJtStr: rawUmurJt,
          umurJtNum: parsedUmurJtNum,
          umurFakturDays: umurFakturDays,
          namaPelanggan: String(row[7] || ''),
          namaPenjual: namaPenjual,
          namaKontak: namaKontak,
          tanggalJt: String(row[10] || '')
        });
      }
    }
  }

  filteredRows.sort(function(a, b) {
    var nameA = a.namaPelanggan.toLowerCase();
    var nameB = b.namaPelanggan.toLowerCase();
    if (nameA < nameB) return -1;
    if (nameA > nameB) return 1;
    var fA = a.noFaktur.toLowerCase();
    var fB = b.noFaktur.toLowerCase();
    if (fA < fB) return -1;
    if (fA > fB) return 1;
    return 0;
  });

  var confData = userConf.confData;
  var bankMap = {};
  for (var b = 1; b < confData.length; b++) {
    var depoCode = String(confData[b][14] || '').trim();
    var bankInfo = String(confData[b][15] || '').trim();
    if (depoCode && bankInfo) {
      if (!bankMap[depoCode]) bankMap[depoCode] = [];
      if (bankMap[depoCode].indexOf(bankInfo) === -1) {
        bankMap[depoCode].push(bankInfo);
      }
    }
  }

  var bankOptions = [];
  var prefixesGrup1 = userConf.prefixesGrup1;
  var primaryDepoCode = userConf.primaryDepoCode;

  Object.keys(bankMap).forEach(function(depo) {
    var isMatched = (prefixesGrup1.length === 0);
    if (!isMatched) {
      for (var g = 0; g < prefixesGrup1.length; g++) {
        var pref = prefixesGrup1[g];
        if (pref && (pref === depo || depo.indexOf(pref) !== -1 || pref.indexOf(depo) !== -1)) {
          isMatched = true;
          break;
        }
      }
    }

    if (isMatched) {
      var isPrimary = Boolean(primaryDepoCode && (depo === primaryDepoCode || depo.indexOf(primaryDepoCode) !== -1 || primaryDepoCode.indexOf(depo) !== -1));
      bankOptions.push({
        depo: depo,
        banks: bankMap[depo],
        isLocked: isPrimary
      });
    }
  });

  var cloudWatchlist = [];
  if (userConf.hasWatchlistAccess && typeof getUserWatchlistFromCloud === 'function') {
    cloudWatchlist = getUserWatchlistFromCloud(cleanUsername);
  }

  var nopelItems = [];
  var nopelWaktuPembaruan = '-';
  if (userConf.hasNopelAccess && typeof buildNopelPayload_ === 'function') {
    var nopelRes = buildNopelPayload_(ss, userConf.userNopelPrefix, userConf.userNopelSales);
    if (nopelRes && nopelRes.success) {
      nopelItems = nopelRes.items || [];
      nopelWaktuPembaruan = nopelRes.waktuPembaruan || '-';
    }
  }

  var arToCache = {
    items: filteredRows,
    bankOptions: bankOptions,
    isInv: userConf.isInv,
    hasSummaryAccess: userConf.hasSummaryAccess,
    hasWatchlistAccess: userConf.hasWatchlistAccess,
    hasNopelAccess: userConf.hasNopelAccess,
    hasPelunasanAccess: userConf.hasPelunasanAccess,
    hasWatermark: userConf.hasWatermark,
    waktuPembaruan: waktuPembaruan,
    notifikasi: userConf.notifikasi || '',
    _nopelPrefix: userConf.userNopelPrefix,
    _nopelSales: userConf.userNopelSales
  };
  setChunkedCache_(cache, arCacheKey, arToCache, CACHE_TTL_SECONDS);

  if (userConf.hasNopelAccess) {
    setChunkedCache_(cache, nopelCacheKey, {
      items: nopelItems,
      waktuPembaruan: nopelWaktuPembaruan
    }, CACHE_TTL_SECONDS);
  }

  return {
    success: true,
    fromServerCache: false,
    username: session.username,
    expiresAt: session.expiresAt,
    items: filteredRows,
    bankOptions: bankOptions,
    isInv: userConf.isInv,
    hasSummaryAccess: userConf.hasSummaryAccess,
    hasWatchlistAccess: userConf.hasWatchlistAccess,
    hasNopelAccess: userConf.hasNopelAccess,
    hasPelunasanAccess: userConf.hasPelunasanAccess,
    hasWatermark: userConf.hasWatermark,
    cloudWatchlist: cloudWatchlist,
    waktuPembaruan: waktuPembaruan,
    notifikasi: userConf.notifikasi || '',
    nopelItems: nopelItems,
    nopelWaktuPembaruan: nopelWaktuPembaruan
  };
}

function authDrive() {
  DriveApp.getRootFolder();
}
