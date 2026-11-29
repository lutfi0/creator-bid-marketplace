@echo off
rem Double-click this file on Windows to build and start BidBrief and open it in the browser.
rem It needs Docker Desktop, running. Nothing else has to be installed.
setlocal
cd /d "%~dp0"

where docker >nul 2>nul
if errorlevel 1 (
  echo Docker is not installed. Get Docker Desktop from https://docs.docker.com/get-docker/
  goto :failed
)
docker info >nul 2>nul
if errorlevel 1 (
  echo Docker is not running. Start Docker Desktop, wait until it says it is running, and run this again.
  goto :failed
)

echo Building and starting BidBrief. The first time takes a few minutes.
docker compose up -d --build --wait
if errorlevel 1 (
  echo.
  echo BidBrief did not start. "docker compose logs" shows why. If a port is taken, create a file
  echo called .env here with one line such as WEB_PORT=8090 and run this again.
  goto :failed
)

set "PORT=8080"
if exist .env for /f "usebackq tokens=1,2 delims== " %%a in (".env") do if "%%a"=="WEB_PORT" set "PORT=%%b"
echo.
echo BidBrief is running at http://localhost:%PORT%
echo To stop it and keep the data: docker compose stop
if not defined BIDBRIEF_NO_BROWSER (
  start "" "http://localhost:%PORT%"
  pause
)
exit /b 0

:failed
if not defined BIDBRIEF_NO_BROWSER pause
exit /b 1
