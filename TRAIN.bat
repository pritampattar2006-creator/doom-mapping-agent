@echo off
rem One command to train, benchmark and report. Run again to continue. Optional: TRAIN.bat --hours 6
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (echo Setup is missing. & pause & exit /b 1)
set "TEMP=%~dp0.devforge\tmp"
set "TMP=%~dp0.devforge\tmp"
set "PYTHONUTF8=1"
if not exist "%TEMP%" mkdir "%TEMP%"
title DOOM agent training - close this window to stop
".venv\Scripts\python.exe" -u training\pipeline.py %*
pause
