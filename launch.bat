@echo off
start /b node server.js
timeout /t 2 >nul
npm start