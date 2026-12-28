@echo off
setlocal
cd /d "%~dp0"
if not exist external\core\tools\msvc.cmd (
    echo Run git submodule update --init first.
    exit /b 1
)
call external\core\tools\msvc.cmd || exit /b 1
if not exist out mkdir out
cl %MC_CXXFLAGS% /Iexternal\core\src /Foout\world.obj /Fdout\compile.pdb src\world.cpp || exit /b 1
link %MC_LDFLAGS% /OUT:out\world.exe out\world.obj || exit /b 1
