@echo off
start "" powershell.exe -NoProfile -STA -WindowStyle Hidden -File "%~dp0scripts\desktop.ps1" %*
