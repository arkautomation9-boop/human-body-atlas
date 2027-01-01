@echo off
rem Double-click to open the Human body atlas. Close this window to stop it.
title Human body atlas
if not exist "%~dp0web\index.html" goto notextracted
if not exist "%~dp0tools\serve.py" goto notextracted

py -3 --version >nul 2>&1
if not errorlevel 1 goto usepy
python --version >nul 2>&1
if not errorlevel 1 goto usepython

echo Python 3 is needed and was not found.
echo Install it from https://www.python.org/downloads/ and then open this file again.
goto failed

:usepy
py -3 "%~dp0tools\serve.py"
if errorlevel 1 goto failed
exit /b 0

:usepython
python "%~dp0tools\serve.py"
if errorlevel 1 goto failed
exit /b 0

:notextracted
echo The app's files were not found next to this launcher.
echo If you opened it inside a ZIP file, extract the whole ZIP first.

:failed
echo.
pause
exit /b 1
