@echo off
REM Roda o recebimento automatico do Agency Machine (sem IA, so arquivos+CRM).
cd /d "%~dp0"
python receber-zay.py >> recebimento.log 2>&1
