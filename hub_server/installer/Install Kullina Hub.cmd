@echo off
rem Installs Kullina Hub: Windows asks for administrator rights, then install.ps1 in this folder runs and says what it did.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File \"{0}\" -Pause' -f '%~dp0install.ps1')"
