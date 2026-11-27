@echo off
rem One-click demo of the latest model: shows the AI playing the four map types.
cd /d "%~dp0latest"
if not exist "..\.venv\Scripts\python.exe" (echo Setup is missing. & pause & exit /b 1)
set "TEMP=%~dp0.devforge\tmp"
set "TMP=%~dp0.devforge\tmp"
set "PYTHONUTF8=1"
set "OMP_NUM_THREADS=1"
if not exist "%TEMP%" mkdir "%TEMP%"
"..\.venv\Scripts\python.exe" training\watch.py --tour --episodes 3 %*
if errorlevel 1 pause
