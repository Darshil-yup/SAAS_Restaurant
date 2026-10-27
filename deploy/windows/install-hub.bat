@echo off
title Kullina POS Hub - Installer
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "install-hub.ps1"
pause
