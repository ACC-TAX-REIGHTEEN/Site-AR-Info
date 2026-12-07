import configparser
import os
import sys
import re
import json
import hashlib
import warnings
from datetime import datetime
import gspread
import pandas as pd

warnings.filterwarnings('ignore', category=UserWarning, module='pandas')

CONFIG_FILE = 'config.conf'
CREDENTIALS_FILE = 'credentials.json'
INPUT_FILE = 'ARClean_temp.xlsx'
CACHE_HASH_FILE = '.cache_hash_piutang.txt'

def baca_excel(filepath):
    for engine in ['calamine', 'openpyxl', 'xlrd']:
        try:
            return pd.read_excel(filepath, engine=engine)
        except Exception:
            continue
    return pd.read_excel(filepath)

def sinkronkan_data_sheets():
    try:
        if not os.path.exists(INPUT_FILE):
            print(f"--> [ERROR] File sumber {INPUT_FILE} tidak ditemukan!")
            return

        print(f"--> Membaca data dari {INPUT_FILE}...")
        df = baca_excel(INPUT_FILE)
        
        df_subset = df.iloc[:, :11].copy()
        df_subset = df_subset.fillna('')
        data_baru = df_subset.values.tolist()

        if not data_baru:
            print("--> [INFO] File Excel tidak memiliki data untuk ditulis.")
            return

        data_str = df_subset.to_json(orient='records', date_format='iso')
        current_hash = hashlib.sha256(data_str.encode('utf-8')).hexdigest()

        if os.path.exists(CACHE_HASH_FILE):
            with open(CACHE_HASH_FILE, 'r', encoding='utf-8') as f:
                cached_hash = f.read().strip()
            if cached_hash == current_hash:
                print("--> [IDEMPOTENT] Data Piutang identik 100% dengan Cloud. Penulisan ke Google Sheets dilewati, cap waktu lama dipertahankan.")
                return

        if not os.path.exists(CONFIG_FILE):
            print(f"--> [ERROR] File {CONFIG_FILE} tidak ditemukan!")
            return

        config = configparser.ConfigParser(inline_comment_prefixes='#')
        config.read(CONFIG_FILE, encoding='utf-8')

        url_ss = config.get('URL', 'url_ss', fallback='').strip()
        nama_sheet = config.get('URL', 'url_ss_sheet', fallback='Piutang').strip()

        match_ss = re.search(r'/d/([a-zA-Z0-9-_]+)', url_ss)
        spreadsheet_id = match_ss.group(1) if match_ss else url_ss

        if not os.path.exists(CREDENTIALS_FILE):
            print(f"--> [ERROR] File otentikasi {CREDENTIALS_FILE} tidak ditemukan!")
            return

        print("--> Melakukan otentikasi dengan credentials.json...")
        gc = gspread.service_account(filename=CREDENTIALS_FILE)

        print("--> Membuka Google Spreadsheet...")
        spreadsheet = gc.open_by_key(spreadsheet_id)
        worksheet = spreadsheet.worksheet(nama_sheet)

        print("--> Data terverifikasi baru. Menghapus data lama dari baris 2 (Kolom A2:K)...")
        worksheet.batch_clear(['A2:K'])

        jumlah_baris = len(data_baru)
        print(f"--> Menuliskan {jumlah_baris} baris data baru mulai sel A2...")
        worksheet.update(values=data_baru, range_name='A2', value_input_option='USER_ENTERED')

        bulan_indo = {
            1: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr', 5: 'Mei', 6: 'Jun',
            7: 'Jul', 8: 'Ags', 9: 'Sep', 10: 'Okt', 11: 'Nov', 12: 'Des'
        }
        sekarang = datetime.now()
        nama_bulan = bulan_indo[sekarang.month]
        waktu_pembaruan = sekarang.strftime(f"%d {nama_bulan} %Y - %H.%M")

        print("--> Menuliskan waktu pembaruan ke sel L2...")
        worksheet.update(values=[[waktu_pembaruan]], range_name='L2', value_input_option='USER_ENTERED')

        with open(CACHE_HASH_FILE, 'w', encoding='utf-8') as f:
            f.write(current_hash)

        print(f"--> Selesai! Data berhasil diperbarui di Google Sheets pada: {waktu_pembaruan}")

    except Exception as e:
        print(f"--> Terjadi kesalahan: {e}")

if __name__ == '__main__':
    sinkronkan_data_sheets()