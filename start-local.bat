@echo off
REM Double-click to start EMISSIQ locally. Pass -Reseed to reset the database.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1" %*
pause
