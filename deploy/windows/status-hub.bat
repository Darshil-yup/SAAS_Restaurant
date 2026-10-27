@echo off
title Kullina POS Hub - Status
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "status-hub.ps1"
pause
