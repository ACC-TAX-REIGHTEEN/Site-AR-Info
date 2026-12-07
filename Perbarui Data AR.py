import os
import sys
import glob
import shutil
import subprocess

def main():
    current_dir = os.path.dirname(os.path.abspath(__file__))

    if os.path.basename(current_dir) == 'Dapur':
        dapur_dir = current_dir
        root_dir = os.path.dirname(current_dir)
    else:
        dapur_dir = os.path.join(current_dir, 'Dapur')
        root_dir = current_dir

    print("--> === OTOMATISASI PEMBARUAN DATABASE ARCOL SITUS ===")

    if not os.path.exists(dapur_dir):
        print(f"--> [ERROR] Folder '{dapur_dir}' tidak ditemukan!")
        input("Program telah selesai di jalankan dan tekan enter untuk keluar.")
        return

    src_pelunasan = os.path.join(root_dir, 'Pelunasan.xls')
    dst_pelunasan = os.path.join(dapur_dir, 'Pelunasan.xls')

    if os.path.exists(src_pelunasan):
        try:
            shutil.copy2(src_pelunasan, dst_pelunasan)
            print("--> [OK] Berkas 'Pelunasan.xls' berhasil disalin ke folder Dapur.")
        except Exception as e:
            print(f"--> [PERINGATAN] Gagal menyalin 'Pelunasan.xls': {e}")
    elif os.path.exists(dst_pelunasan):
        print("--> [INFO] 'Pelunasan.xls' tidak ditemukan di root, menggunakan berkas yang ada di Dapur.")
    else:
        print("--> [INFO] Berkas 'Pelunasan.xls' tidak ditemukan. Pelunasan tidak disertakan atau tidak diperbarui.")

    required_files = [
        '__init__.py',
        '1_CopyData.py',
        '2_AdjDateFormat.py',
        '3_CleanerAccPelunasan.py',
        '4_FilterPelunasan_Master.py',
        '5_ARInjectionToSS.py',
        'client_secret.json',
        'config.conf',
        'credentials.json',
    ]

    missing_files = [
        f for f in required_files
        if not os.path.exists(os.path.join(dapur_dir, f))
    ]

    if missing_files:
        print("--> [ERROR] Proses digagalkan! Berkas berikut tidak ditemukan di folder Dapur:")
        for mf in missing_files:
            print(f"--> - {mf}")
        input("Program telah selesai di jalankan dan tekan enter untuk keluar.")
        return

    print("--> [OK] Semua berkas persyaratan lengkap.")

    xlsx_files = glob.glob(os.path.join(dapur_dir, '*.xlsx'))
    xlsx_to_delete = [f for f in xlsx_files if 'master' not in os.path.basename(f).lower()]

    if xlsx_to_delete:
        print(f"--> [INFO] Ditemukan {len(xlsx_to_delete)} berkas Excel sisa sementara. Menghapus...")
        for xfile in xlsx_to_delete:
            try:
                os.remove(xfile)
                print(f"--> - Berhasil menghapus: {os.path.basename(xfile)}")
            except Exception as e:
                print(f"--> - Gagal menghapus {os.path.basename(xfile)}: {e}")
    else:
        print("--> [INFO] Tidak ada berkas .xlsx sementara yang perlu dihapus.")

    scripts_to_run = [
        '1_CopyData.py', 
        '2_AdjDateFormat.py', 
        '3_CleanerAccPelunasan.py', 
        '4_FilterPelunasan_Master.py', 
        '5_ARInjectionToSS.py'
    ]

    for script_name in scripts_to_run:
        print(f"--> MENJALANKAN: {script_name}")
        result = subprocess.run([sys.executable, script_name], cwd=dapur_dir)

        if result.returncode != 0:
            print(f"--> [ERROR] Skrip {script_name} berhenti dengan kesalahan (Code: {result.returncode}).")
            break

    input("Program telah selesai di jalankan dan tekan enter untuk keluar.")

if __name__ == '__main__':
    main()