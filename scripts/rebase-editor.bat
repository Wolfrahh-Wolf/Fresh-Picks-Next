@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0rebase-editor.ps1" %1
