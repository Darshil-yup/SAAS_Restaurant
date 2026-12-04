@echo off
rem Removes Kullina Hub (the restaurant's data is kept): Windows asks for administrator rights, then uninstall.ps1 in this folder runs and says what it did.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File \"{0}\" -Pause' -f '%~dp0uninstall.ps1')"
