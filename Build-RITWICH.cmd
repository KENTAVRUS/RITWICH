@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul || goto :prerequisites
if exist ".work\cargo\bin\rustc.exe" if exist ".work\tools\node_modules\.bin\pnpm.cmd" if exist ".work\vendor" goto :cached
where cargo.exe >nul 2>nul || goto :prerequisites
where pnpm.cmd >nul 2>nul || goto :prerequisites
call pnpm.cmd install --frozen-lockfile || goto :failed
call pnpm.cmd test || goto :failed
call pnpm.cmd exec tauri build --no-bundle || goto :failed
goto :package

:cached
set "CARGO_HOME=%CD%\.work\cargo"
set "PATH=%CD%\.work\cargo\bin;%CD%\.work\tools\node_modules\.bin;%PATH%"
set "CARGO_BUILD_JOBS=8"
set "CARGO_PROFILE_RELEASE_OPT_LEVEL=2"
set "CARGO_PROFILE_RELEASE_CODEGEN_UNITS=32"
set "CARGO_PROFILE_RELEASE_STRIP=debuginfo"
set "CARGO_PROFILE_RELEASE_BUILD_OVERRIDE_OPT_LEVEL=0"
if not exist "node_modules\.bin\vite.cmd" call pnpm.cmd install --offline --frozen-lockfile --store-dir .work/store || goto :failed
call pnpm.cmd test || goto :failed
call pnpm.cmd build || goto :failed
cargo build --offline --release --locked --features tauri/custom-protocol --bin ritwich --manifest-path src-tauri/Cargo.toml || goto :failed

:package
node scripts\check-icon.mjs "src-tauri\target\release\ritwich.exe" || goto :failed
if not exist "src-tauri\target\release\ritwich.exe" goto :failed
if not exist "release-codex" mkdir "release-codex"
copy /Y "src-tauri\target\release\ritwich.exe" "release-codex\RITWICH.exe" >nul || goto :failed
copy /Y "THIRD_PARTY_NOTICES.md" "release-codex\" >nul || goto :failed
copy /Y "LICENSE" "release-codex\" >nul || goto :failed
copy /Y "public\RITWICH.svg" "release-codex\" >nul || goto :failed
copy /Y "src-tauri\icons\icon.ico" "release-codex\RITWICH.ico" >nul || goto :failed
echo Ready: %CD%\release-codex\RITWICH.exe
exit /b 0
:prerequisites
echo Requires Node.js 22.14 or newer, pnpm, Rust MSVC, Visual Studio C++ Build Tools, Windows SDK and WebView2.
:failed
echo RITWICH build did not finish.
exit /b 1
