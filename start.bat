@echo off
chcp 65001 >nul
cd /d "%~dp0"

set WEB_PORT=8080
set XT_PORT=8766

echo ========================================
echo   CAD 측정 뷰어 — 원클릭 실행
echo   x_t 변환 서버 : %XT_PORT%
echo   웹 뷰어 서버  : %WEB_PORT%
echo ========================================
echo.

where python >nul 2>&1
if errorlevel 1 (
    echo [오류] Python이 설치되어 있지 않거나 PATH에 없습니다.
    pause
    exit /b 1
)

echo [1/3] x_t 변환 서버 시작...
start "CAD x_t 변환 서버 (%XT_PORT%)" cmd /k "cd /d "%~dp0" && python server/convert_server.py"

echo [2/3] 웹 서버 시작...
timeout /t 2 /nobreak >nul
start "CAD 웹 서버 (%WEB_PORT%)" cmd /k "cd /d "%~dp0" && python -m http.server %WEB_PORT%"

echo [3/3] 브라우저 열기...
timeout /t 2 /nobreak >nul
start "" "http://localhost:%WEB_PORT%"

echo.
echo 실행 완료. 두 개의 서버 창이 열렸습니다.
echo   - x_t 변환: http://127.0.0.1:%XT_PORT%/health
echo   - 웹 뷰어:  http://localhost:%WEB_PORT%
echo.
echo 종료하려면 각 서버 창에서 Ctrl+C 를 누르세요.
pause