@echo off
REM Recebimento (pacotes) + Midia (imagens->MinIO). Sem IA, so arquivos+CRM.
cd /d "%~dp0"
"C:\Users\herik\AppData\Local\Programs\Python\Python312\python.exe" receber-zay.py >> recebimento.log 2>&1
"C:\Users\herik\AppData\Local\Programs\Python\Python312\python.exe" midia-zay.py >> recebimento.log 2>&1
