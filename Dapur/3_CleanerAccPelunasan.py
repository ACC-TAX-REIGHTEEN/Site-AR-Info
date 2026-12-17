import os
import re
import sys
import pandas as pd

config_file = 'config.conf'
run_pelunasan = False

if os.path.exists(config_file):
    with open(config_file, 'r', encoding='utf-8', errors='ignore') as f:
        lines = [line.strip() for line in f.readlines()]
    if '[CONF]' in lines:
        idx = lines.index('[CONF]')
        for line in lines[idx + 1:]:
            line_clean = line.replace(' ', '').lower()
            if line_clean.startswith('['):
                break
            if 'conf_pay=ya' in line_clean:
                run_pelunasan = True
                break
else:
    run_pelunasan = True

if not run_pelunasan:
    print("--> Proses Pelunasan di-skip berdasarkan config.conf.")
    sys.exit()

input_file = 'Pelunasan.xls'
if not os.path.exists(input_file):
    if os.path.exists('Piutang.xls'):
        input_file = 'Piutang.xls'
    else:
        print(f"--> File {input_file} tidak ditemukan!")
        sys.exit()

df_raw = None
for eng in ['calamine', 'xlrd', 'openpyxl']:
    try:
        df_raw = pd.read_excel(input_file, header=None, engine=eng)
        break
    except Exception:
        continue

if df_raw is None:
    df_raw = pd.read_excel(input_file, header=None)

header_idx = None
for idx, row in df_raw.iterrows():
    row_text = " ".join([str(val).strip().lower() for val in row.dropna()])
    if 'no. pelanggan' in row_text or 'no.pelanggan' in row_text:
        header_idx = idx
        break

if header_idx is None:
    header_idx = 3

header_row = df_raw.iloc[header_idx]
valid_col_indices = [
    col_idx for col_idx, val in header_row.items()
    if pd.notna(val) and str(val).strip() != ''
]

col_mapping = {
    'no. pelanggan': 'No. Pelanggan',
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

df_data = df_raw.iloc[header_idx + 1:, valid_col_indices].copy()
raw_headers = [str(header_row[c]).strip() for c in valid_col_indices]
df_data.columns = [col_mapping.get(h.lower(), h) for h in raw_headers]

col_pelanggan = 'No. Pelanggan' if 'No. Pelanggan' in df_data.columns else df_data.columns[0]
col_form = 'No. Form' if 'No. Form' in df_data.columns else df_data.columns[-1]

df_data = df_data.dropna(subset=[col_pelanggan, col_form], how='all')
mask_bukan_header = ~df_data[col_pelanggan].astype(str).str.lower().str.contains('no. pelanggan|total|grand total', na=False)
mask_ada_form = df_data[col_form].notna() & (df_data[col_form].astype(str).str.strip() != '')
df_data = df_data[mask_bukan_header & mask_ada_form].copy()

def bersihkan_angka(val):
    if pd.isna(val) or val is None:
        return 0.0
    if isinstance(val, (int, float)):
        return float(val)

    val_str = str(val).strip()
    if not val_str or val_str.lower() == 'nan' or val_str.startswith('#'):
        return 0.0

    if '.' in val_str and ',' in val_str:
        val_str = val_str.replace('.', '').replace(',', '.')
    elif ',' in val_str:
        val_str = val_str.replace(',', '.')
    elif '.' in val_str:
        parts = val_str.split('.')
        if len(parts) > 2 or (len(parts) == 2 and len(parts[1]) == 3):
            val_str = val_str.replace('.', '')

    try:
        return float(val_str)
    except ValueError:
        return 0.0

num_cols = ['Nilai Faktur', 'Total Diterima', 'Nilai terima', 'Diskon']
for col in num_cols:
    if col in df_data.columns:
        df_data[col] = df_data[col].apply(bersihkan_angka)

if 'Term' in df_data.columns:
    df_data['Term'] = df_data['Term'].apply(lambda x: int(bersihkan_angka(x)))

str_cols = ['No. Pelanggan', 'Nama Pelanggan', 'No. Faktur', 'No. Form', 'Nama Bank', 'No Cek', 'Nama Penjual']
for col in str_cols:
    if col in df_data.columns:
        df_data[col] = df_data[col].fillna('').astype(str).str.strip()
        df_data[col] = df_data[col].apply(lambda x: re.sub(r'\.0$', '', x) if x.endswith('.0') else x)

hasil_df = df_data.reset_index(drop=True)

output_file = 'Pelunasan_temp.xlsx'
hasil_df.to_excel(output_file, index=False)

print(f"--> File {output_file} telah berhasil dibuat ({len(hasil_df)} baris data diproses).")