@echo off
setlocal
rem Deletes everything installed or trained for this project. Only touches folders next to this file.
rem GPU drivers and Windows settings are not touched.
cd /d "%~dp0" || exit /b 1
if not exist "validate.py" goto wrong
if not exist "submission\agent.py" goto wrong

echo This permanently deletes, inside %CD% :
echo   .devforge   (uv, Python, caches, trained models, logs)
echo   .venv       (installed packages, PyTorch)
echo   latest      (cloned application and its trained model)
echo   training\checkpoints   (training checkpoints and logs)
echo   submission\weights\*   (trained weights, .gitkeep is kept)
echo   Python caches and replay files
echo.
echo Source code is kept. Anything already committed to Git stays in Git history.
echo Close any running training first.
echo.
if /i "%~1"=="/y" goto wipe
choice /c YN /m "Delete everything"
if errorlevel 2 exit /b 0

:wipe
if exist ".devforge" rmdir /s /q ".devforge"
if exist ".venv" rmdir /s /q ".venv"
if exist "latest\.git" rmdir /s /q "latest"
if exist "training" if exist "training\checkpoints" rmdir /s /q "training\checkpoints"
if exist "submission\weights" (
  for /d %%D in ("submission\weights\*") do rmdir /s /q "%%D"
  for /f "delims=" %%F in ('dir /b /a-d "submission\weights" 2^>nul') do if /i not "%%F"==".gitkeep" del /f /q "submission\weights\%%F"
)
for %%R in (env tests submission training) do if exist "%%R" (
  pushd "%%R"
  for /d /r %%D in (__pycache__*) do if exist "%%D" rmdir /s /q "%%D"
  for /d /r %%D in (*.egg-info) do if exist "%%D" rmdir /s /q "%%D"
  popd
)
if exist "__pycache__" rmdir /s /q "__pycache__"
if exist ".pytest_cache" rmdir /s /q ".pytest_cache"
if exist "_vizdoom" rmdir /s /q "_vizdoom"
del /f /q "_vizdoom.ini" "*.lmp" 2>nul

set LEFT=0
if exist ".devforge" set LEFT=1
if exist ".venv" set LEFT=1
if "%LEFT%"=="1" (
  echo Some files are still in use. Close Python and editors, then run this again.
) else (
  echo Done. Everything was deleted.
)
if /i not "%~1"=="/y" pause
exit /b %LEFT%

:wrong
echo This file must stay in the project folder. Nothing was deleted.
pause
exit /b 1
