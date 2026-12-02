@echo off
REM Roda o recebimento automatico do Agency Machine (sem IA, so arquivos+CRM).
cd /d "%~dp0"
"C:\Users\herik\AppData\Local\Programs\Python\Python312\python.exe" receber-zay.py >> recebimento.log 2>&1
