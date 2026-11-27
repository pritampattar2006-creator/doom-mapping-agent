@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (echo Setup is missing. & pause & exit /b 1)
set "TEMP=%~dp0.devforge\tmp"
set "TMP=%~dp0.devforge\tmp"
set "TORCH_HOME=%~dp0.devforge\cache\torch"
if not exist "%TEMP%" mkdir "%TEMP%"
start "" ".venv\Scripts\pythonw.exe" training\launcher.py
