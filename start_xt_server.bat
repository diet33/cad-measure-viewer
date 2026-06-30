@echo off
chcp 65001 >nul
title CAD x_t 변환 서버
cd /d "%~dp0"
echo ========================================
echo   CAD x_t 변환 서버 (포트 8766)
echo   Siemens NX 필요 — x_t -^> VRML 변환
echo ========================================
echo.
python server/convert_server.py
pause