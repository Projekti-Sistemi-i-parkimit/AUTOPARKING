@echo off
setlocal EnableExtensions
chcp 65001 >nul
title AutoParking

rem ============================================================
rem  AutoParking - nisja me nje klik
rem
rem  Nis serverin dhe hap FAQEN KRYESORE ne shfletues.
rem  Paneli i adminit punon ne nje server me vete (porta 3100) -
rem  adresa e tij shfaqet me poshte, nuk ka lidhje nga faqja kryesore.
rem ============================================================

cd /d "%~dp0"

echo.
echo  ==========================================
echo    AutoParking
echo  ==========================================
echo.

rem --- 1. Kontrollo Node.js -----------------------------------
where node >nul 2>nul
if errorlevel 1 (
    echo  [GABIM] Node.js nuk u gjet. Instaloje Node.js 22+ nga https://nodejs.org
    pause
    exit /b 1
)
for /f "delims=" %%v in ('node --version') do set NODE_VER=%%v
echo  [OK] Node.js %NODE_VER%

rem --- 2. Skedari .env ----------------------------------------
if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo  [INFO] U krijua .env nga .env.example
        echo.
        echo  KUJDES: vendos ADMIN_PASSWORD ^(min. 8 karaktere^) ne skedarin .env
        echo  pa te, faqja punon, por hyrja ne panelin e adminit mbetet e caktivizuar.
        echo  Po hapet .env ne Notepad - ruaje dhe mbylle per te vazhduar...
        start /wait notepad ".env"
    ) else (
        echo  [GABIM] Mungon .env.example - a je ne rrenjen e projektit?
        pause
        exit /b 1
    )
) else (
    echo  [OK] Skedari .env ekziston
)

rem --- 3. Varesite (vetem heren e pare) ------------------------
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
echo  [OK] Varesite jane gati

rem --- 4. Seed: celesi API i ures (shfaqet VETEM heren e pare) -
call npm run seed --silent
echo  [OK] Databaza eshte gati  ^(nese u shfaq nje celes i ri pk_..., RUAJE - nuk shfaqet me^)

rem --- 5. Nis serverin - faqja kryesore hapet vete -------------
rem  Serveri e hap shfletuesin sapo eshte vertet gati (OPEN_BROWSER=1).
echo.
echo  Po niset serveri - faqja kryesore hapet vete ne shfletues...
echo  Per ta ndalur: shtyp Ctrl+C ose mbylle kete dritare.
echo  ------------------------------------------
if not defined NO_BROWSER set OPEN_BROWSER=1
node src\server.js

echo.
echo  Serveri u ndal.
pause
endlocal
