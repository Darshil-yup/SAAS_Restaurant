@echo off
title Kullina POS Hub - Uninstaller
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "uninstall-hub.ps1"
pause
