import os
import sys
import json
import hashlib
import re
import warnings
import configparser
from datetime import datetime, timedelta
import pandas as pd

warnings.filterwarnings('ignore', category=UserWarning, module='pandas')

try:
    import gspread
    from google.oauth2.service_account import Credentials as ServiceAccountCredentials
    from google.oauth2.credentials import Credentials as UserCredentials
    from google_auth_oauthlib.flow import InstalledAppFlow
    from google.auth.transport.requests import Request
    from google.auth.exceptions import RefreshError
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaInMemoryUpload
except ImportError:
    print("--> Pasang modul yang dibutuhkan: pip install gspread google-api-python-client google-auth-oauthlib")
    sys.exit()

CONFIG_FILE = 'config.conf'
CREDENTIALS_SA = 'credentials.json'
CLIENT_SECRET_OAUTH = 'client_secret.json'
TOKEN_DRIVE_FILE = 'token_drive.json'

INPUT_TEMP = 'Pelunasan_temp.xlsx'
MASTER_DIR = 'Master'
MASTER_FILE = os.path.join(MASTER_DIR, 'Master_Pelunasan.xlsx')
HASH_CACHE_FILE = os.path.join(MASTER_DIR, '.cache_hash_pelunasan.txt')

SCOPES_DRIVE = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/drive']

if not os.path.exists(CONFIG_FILE):
    print(f"--> File {CONFIG_FILE} tidak ditemukan!")
    sys.exit()

cfg = configparser.ConfigParser(inline_comment_prefixes='#')
cfg.read(CONFIG_FILE, encoding='utf-8')

conf_pay = cfg.get('CONF', 'conf_pay', fallback='ya').strip().lower()
if conf_pay != 'ya':
    print("--> Proses Pelunasan di-skip berdasarkan config.conf (conf_pay != ya).")
    sys.exit()

url_ss = cfg.get('URL', 'url_ss', fallback='').strip()
sheet_pelunasan = cfg.get('URL', 'url_ss_sheet_pay', fallback='Pelunasan').strip()
url_drive_priv = cfg.get('URL', 'url_drive_priv', fallback='').strip()
ref_piutang = cfg.get('URL', 'ref_piutang', fallback='Piutang_temp.xlsx').strip()

match_ss = re.search(r'/d/([a-zA-Z0-9-_]+)', url_ss)
spreadsheet_id = match_ss.group(1) if match_ss else url_ss

match_drive = re.search(r'/folders/([a-zA-Z0-9-_]+)', url_drive_priv)
gdrive_folder_id = match_drive.group(1) if match_drive else url_drive_priv

if not os.path.exists(INPUT_TEMP):
    print(f"--> File sumber {INPUT_TEMP} tidak ditemukan!")
    sys.exit()

os.makedirs(MASTER_DIR, exist_ok=True)

def baca_excel(filepath):
    for engine in ['calamine', 'openpyxl', 'xlrd']:
        try:
            return pd.read_excel(filepath, engine=engine)
        except Exception:
            continue
    return pd.read_excel(filepath)

COL_MAPPING = {
    'no. pelanggan': 'No. Pelanggan',
    'no.pelanggan': 'No. Pelanggan',
    'nama': 'Nama Pelanggan',
    'nama pelanggan': 'Nama Pelanggan',
    'tgl faktur': 'Tgl Faktur',
    'term': 'Term',
    'no. faktur': 'No. Faktur',
    'no. faktur. (so)': 'No. Faktur',
    'nilai faktur': 'Nilai Faktur',
    'total': 'Total Diterima',
    'total diterima': 'Total Diterima',
    'nilai terima': 'Nilai terima',
    'diskon': 'Diskon',
    'nama bank': 'Nama Bank',
    'no': 'No Cek',
    'no cek': 'No Cek',
    'tgl bayar': 'Tgl Cek',
    'tgl cek': 'Tgl Cek',
    'nama penjual': 'Nama Penjual',
    'no. pelunasan': 'No. Form',
    'no. form': 'No. Form'
}

def normalisasi_kolom(df):
    df.columns = [COL_MAPPING.get(str(c).strip().lower(), str(c).strip()) for c in df.columns]
    return df

BULAN_INDO_MAP = {
    'jan': '01', 'feb': '02', 'mar': '03', 'apr': '04',
    'mei': '05', 'jun': '06', 'jul': '07', 'ags': '08',
    'agu': '08', 'sep': '09', 'okt': '10', 'nop': '11',
    'nov': '11', 'des': '12'
}
BULAN_INDO_NAMA = {
    '01': 'Jan', '02': 'Feb', '03': 'Mar', '04': 'Apr',
    '05': 'Mei', '06': 'Jun', '07': 'Jul', '08': 'Ags',
    '09': 'Sep', '10': 'Okt', '11': 'Nop', '12': 'Des'
}

def parse_tgl_indo(val):
    if pd.isna(val) or not val:
        return pd.NaT
    if isinstance(val, (datetime, pd.Timestamp)):
        return pd.Timestamp(val)
    val_str = str(val).strip().lower()
    for b_nama, b_num in BULAN_INDO_MAP.items():
        if b_nama in val_str:
            val_str = val_str.replace(b_nama, b_num)
            break
    clean_date = re.sub(r'[^0-9\s/-]', '', val_str).strip()
    try:
        return pd.to_datetime(clean_date, dayfirst=True, errors='coerce')
    except Exception:
        return pd.NaT

def generate_watermark():
    now = datetime.now()
    bln = BULAN_INDO_NAMA.get(now.strftime('%m'), now.strftime('%b'))
    return f"{now.strftime('%d')} {bln} {now.strftime('%Y - %H.%M')}"

df_temp = normalisasi_kolom(baca_excel(INPUT_TEMP))

for col in ['No. Pelanggan', 'No. Faktur', 'No. Form']:
    if col in df_temp.columns:
        df_temp[col] = df_temp[col].fillna('').astype(str).str.strip()
        df_temp[col] = df_temp[col].apply(lambda x: re.sub(r'\.0$', '', x) if x.endswith('.0') else x)

if os.path.exists(MASTER_FILE):
    try:
        df_master = normalisasi_kolom(baca_excel(MASTER_FILE))
        for col in ['No. Pelanggan', 'No. Faktur', 'No. Form']:
            if col in df_master.columns:
                df_master[col] = df_master[col].fillna('').astype(str).str.strip()
                df_master[col] = df_master[col].apply(lambda x: re.sub(r'\.0$', '', x) if x.endswith('.0') else x)
        df_combined = pd.concat([df_master, df_temp], ignore_index=True)
    except Exception as e:
        print(f"--> Peringatan membaca Master: {e}. Menggunakan data baru.")
        df_combined = df_temp.copy()
else:
    df_combined = df_temp.copy()

if 'No. Form' in df_combined.columns and 'No. Faktur' in df_combined.columns:
    df_combined = df_combined.drop_duplicates(subset=['No. Form', 'No. Faktur'], keep='last')
else:
    df_combined = df_combined.drop_duplicates(keep='last')

if os.path.exists(ref_piutang):
    try:
        df_ref = normalisasi_kolom(baca_excel(ref_piutang))
        if 'No. Pelanggan' in df_ref.columns and 'Nama Penjual' in df_ref.columns:
            df_ref['No. Pelanggan'] = df_ref['No. Pelanggan'].astype(str).str.strip()
            map_sales = df_ref.dropna(subset=['Nama Penjual']).drop_duplicates('No. Pelanggan').set_index('No. Pelanggan')['Nama Penjual'].to_dict()
            mask_sales_kosong = df_combined['Nama Penjual'].isna() | (df_combined['Nama Penjual'].astype(str).str.strip() == '')
            df_combined.loc[mask_sales_kosong, 'Nama Penjual'] = df_combined.loc[mask_sales_kosong, 'No. Pelanggan'].map(map_sales)
            print("--> Enrichment Nama Penjual berhasil dicocokkan.")
    except Exception as e:
        print(f"--> Enrichment dilewati ({e})")

kolom_layout = [
    'No. Pelanggan', 'Nama Pelanggan', 'Tgl Faktur', 'Term',
    'No. Faktur', 'Nilai Faktur', 'Total Diterima', 'Nilai terima',
    'Diskon', 'Nama Bank', 'No Cek', 'Tgl Cek',
    'Nama Penjual', 'No. Form'
]

kolom_master = [c for c in kolom_layout if c in df_combined.columns] + [c for c in df_combined.columns if c not in kolom_layout]
df_combined = df_combined[kolom_master]

if os.path.exists(MASTER_FILE):
    backup_file = MASTER_FILE.replace('.xlsx', '.bak.xlsx')
    try:
        if os.path.exists(backup_file):
            os.remove(backup_file)
        os.rename(MASTER_FILE, backup_file)
    except Exception:
        pass

df_combined.to_excel(MASTER_FILE, index=False)
print(f"--> Master lokal tersimpan: {MASTER_FILE} (Total: {len(df_combined)} transaksi).")

tgl_kolom = 'Tgl Cek' if 'Tgl Cek' in df_combined.columns else 'Tgl Faktur'
parsed_dates = df_combined[tgl_kolom].apply(parse_tgl_indo)

sekarang = datetime.now()
tgl_min_aktif = sekarang - timedelta(days=45)
tgl_max_aktif = sekarang + timedelta(days=45)

mask_aktif = (parsed_dates >= tgl_min_aktif) & (parsed_dates <= tgl_max_aktif)
mask_arsip = (parsed_dates < tgl_min_aktif)

df_aktif = df_combined[mask_aktif].copy().reset_index(drop=True)
df_arsip = df_combined[mask_arsip].copy().reset_index(drop=True)

for col in kolom_layout:
    if col not in df_aktif.columns:
        df_aktif[col] = ''

df_aktif_ordered = df_aktif[kolom_layout].copy()

active_data_str = df_aktif_ordered.to_json(orient='records', date_format='iso')
active_hash = hashlib.sha256(active_data_str.encode('utf-8')).hexdigest()

data_berubah = True
if os.path.exists(HASH_CACHE_FILE):
    with open(HASH_CACHE_FILE, 'r') as hf:
        if hf.read().strip() == active_hash:
            data_berubah = False

if not data_berubah:
    print("--> [IDEMPOTENT] Data identik dengan Cloud. Upload Sheets dilewati, cap waktu lama dipertahankan.")
else:
    if spreadsheet_id and os.path.exists(CREDENTIALS_SA):
        try:
            print("--> Menghubungkan ke Google Sheets...")
            gc = gspread.service_account(filename=CREDENTIALS_SA)
            sh = gc.open_by_key(spreadsheet_id)
            
            try:
                ws = sh.worksheet(sheet_pelunasan)
            except gspread.WorksheetNotFound:
                ws = sh.add_worksheet(title=sheet_pelunasan, rows="3000", cols="20")
            
            ws.batch_clear(['A2:O'])
            
            if not df_aktif_ordered.empty:
                df_upload = df_aktif_ordered.fillna('')
                ws.update(df_upload.values.tolist(), range_name='A2')
            
            watermark_text = generate_watermark()
            ws.update([[watermark_text]], range_name='O2')
            
            with open(HASH_CACHE_FILE, 'w') as hf:
                hf.write(active_hash)
                
            print(f"--> [SUKSES] {len(df_aktif_ordered)} baris data diunggah ke '{sheet_pelunasan}'.")
            print(f"--> [CAP AIR] Diperbarui di sel O2: {watermark_text}")
        except Exception as e:
            print(f"--> [ERROR] Gagal upload ke Google Sheets: {e}")
    else:
        print("--> Lewati Google Sheets: Spreadsheet ID atau credentials.json tidak tersedia.")

def get_drive_service():
    creds = None
    if os.path.exists(TOKEN_DRIVE_FILE):
        creds = UserCredentials.from_authorized_user_file(TOKEN_DRIVE_FILE, SCOPES_DRIVE)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            try:
                creds.refresh(Request())
            except RefreshError:
                print("--> [INFO] Token Drive kedaluwarsa/dicabut. Menghapus token lama dan login ulang...")
                creds = None
                try:
                    os.remove(TOKEN_DRIVE_FILE)
                except OSError:
                    pass

        if not creds or not creds.valid:
            if not os.path.exists(CLIENT_SECRET_OAUTH):
                print(f"--> [INFO] {CLIENT_SECRET_OAUTH} belum ada. Lewati sinkronisasi arsip ke Drive.")
                return None
            print("--> Menyiapkan login Google Drive akun pemilik (hanya sekali)...")
            flow = InstalledAppFlow.from_client_secrets_file(CLIENT_SECRET_OAUTH, SCOPES_DRIVE)
            creds = flow.run_local_server(port=0, access_type='offline', prompt='consent')

        with open(TOKEN_DRIVE_FILE, 'w') as token:
            token.write(creds.to_json())

    return build('drive', 'v3', credentials=creds)

if not df_arsip.empty and gdrive_folder_id:
    try:
        drive_service = get_drive_service()
        if drive_service:
            print("--> Mengunggah arsip bulanan ke Google Drive privat...")
            df_arsip_parsed = parsed_dates[mask_arsip]
            df_arsip['Periode_Bulan'] = df_arsip_parsed.dt.strftime('%Y-%m')
            
            query = f"'{gdrive_folder_id}' in parents and trashed = false"
            drive_files = drive_service.files().list(q=query, fields="files(id, name)").execute().get('files', [])
            drive_files_dict = {f['name']: f['id'] for f in drive_files}
            
            for periode, group in df_arsip.groupby('Periode_Bulan'):
                if pd.isna(periode) or not periode:
                    continue
                
                filename = f"arsip_lunas_{periode}.json"
                clean_records = json.loads(group.drop(columns=['Periode_Bulan']).to_json(orient='records'))
                json_bytes = json.dumps(clean_records, indent=2, ensure_ascii=False).encode('utf-8')
                media = MediaInMemoryUpload(json_bytes, mimetype='application/json', resumable=False)
                
                if filename in drive_files_dict:
                    file_id = drive_files_dict[filename]
                    drive_service.files().update(fileId=file_id, media_body=media).execute()
                    print(f"    - [UPDATE DRIVE] {filename} ({len(group)} transaksi).")
                else:
                    meta = {'name': filename, 'parents': [gdrive_folder_id]}
                    drive_service.files().create(body=meta, media_body=media, fields='id').execute()
                    print(f"    - [CREATE DRIVE] {filename} ({len(group)} transaksi).")
                    
            print("--> Sinkronisasi arsip cloud Google Drive selesai tanpa kendala kuota.")
    except Exception as e:
        print(f"--> [ERROR] Gagal sinkronisasi arsip ke Google Drive: {e}")