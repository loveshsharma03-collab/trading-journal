@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    py -3.12 -c "import struct; raise SystemExit(struct.calcsize('P') != 8)" >nul 2>&1
    if errorlevel 1 (
        echo Install 64-bit Python 3.12, including the Python launcher, then run this file again.
        echo https://www.python.org/downloads/
        goto failed
    )
    py -3.12 -m venv .venv
    if errorlevel 1 goto failed
)

".venv\Scripts\python.exe" -c "import MetaTrader5" >nul 2>&1
if errorlevel 1 (
    echo Installing the MetaTrader 5 connector for this journal...
    ".venv\Scripts\python.exe" -m pip install MetaTrader5
    if errorlevel 1 goto failed
)

echo Sign in to XM in the MetaTrader 5 desktop terminal and keep both windows open.
".venv\Scripts\python.exe" mt5_sync.py --open-browser
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo The journal could not start. See the message above.
pause
exit /b 1
