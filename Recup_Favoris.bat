@echo off
setlocal enableextensions
chcp 65001 >nul
title Recuperation des favoris (Chrome + Edge)

rem ============================================================
rem  Lance favoris.ps1 (PowerShell integre a Windows).
rem  Aucune installation. A executer dans la session de
rem  l'utilisateur dont on veut recuperer les favoris.
rem ============================================================

cd /d "%~dp0"

if not exist "%~dp0favoris.ps1" (
    echo [ERREUR] favoris.ps1 introuvable dans ce dossier.
    echo Placez ce .bat dans le MEME dossier que favoris.ps1
    goto :fin
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0favoris.ps1"

:fin
echo.
pause
endlocal
