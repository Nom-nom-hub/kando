@echo off
rem Double-click this file to start the Kando team server on Windows.
cd /d "%~dp0"
if not exist "%~dp0kando.exe" (
  echo kando.exe was not found next to this file.
  echo Download the Windows zip again and unzip every file into one folder.
  pause
  exit /b 1
)
if "%DATA_DIR%"=="" set "DATA_DIR=%LOCALAPPDATA%\Kando\data"
if "%PORT%"=="" set "PORT=8080"
echo Starting Kando on port %PORT%. Open http://localhost:%PORT% in your browser.
echo Keep this window open while your team works. Press Ctrl+C to stop the server.
echo Your data stays in: %DATA_DIR%
"%~dp0kando.exe" serve --port %PORT% --data-dir "%DATA_DIR%"
echo.
echo Kando stopped.
pause
