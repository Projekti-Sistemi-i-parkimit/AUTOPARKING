@echo off
setlocal EnableExtensions
chcp 65001 >nul
title AutoParking - Paneli i adminit (serveri online)

rem ============================================================
rem  Paneli i adminit per SERVERIN ONLINE (cloud)
rem
rem  Hap panelin e adminit ne KETE kompjuter (http://localhost:3200)
rem  dhe e lidh me serverin online. Perdore ne laptopin ku eshte
rem  lidhur Arduino me USB, qe maketa dhe telefonat te punojne me
rem  te njejten databaze.
rem
rem  Per projektin lokal (start_app.bat) nuk duhet ky skedar:
rem  aty paneli eshte te http://localhost:3100.
rem ============================================================

rem  Adresa e serverit online (ndryshoje ketu nese ndryshon hostimi):
if not defined API_URL set API_URL=https://autoparking.onrender.com
rem  Porte tjeter nga paneli lokal (3100), qe te mos perzihen sesionet:
set ADMIN_PORT=3200

cd /d "%~dp0"

echo.
echo  ==========================================
echo    AutoParking - Paneli i adminit (online)
echo  ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo  [GABIM] Node.js nuk u gjet. Instaloje Node.js 20+ nga https://nodejs.org
    pause
    exit /b 1
)

cd backend
if not exist "node_modules" (
    echo  [INFO] Po instalohen varesite ^(npm install^) - vetem heren e pare...
    call npm install --no-audit --no-fund
    if errorlevel 1 (
        echo  [GABIM] npm install deshtoi.
        pause
        exit /b 1
    )
)

echo  Serveri online:    %API_URL%
echo  Paneli i adminit:  http://localhost:%ADMIN_PORT%
echo.
echo  Per ta ndalur: shtyp Ctrl+C ose mbylle kete dritare.
echo  ------------------------------------------
if not defined NO_BROWSER set OPEN_BROWSER=1
node src\admin-gateway.js

echo.
echo  Paneli u ndal.
pause
endlocal
