#!/bin/sh
# Profiles the generated C# on a scenario (dotnet-trace in .tools) and prints the hot frames: sh exports/codegen/profile.sh [scenario]
cd "$(dirname "$0")"
export DOTNET_ROOT="$(cd ../../.tools/dotnet10 && pwd -W)"
P="$(cd ../../data/exports/packages/${PKG:-try-godot}/mannequin && pwd -W)/"
../../.tools/dotnet-tools/dotnet-trace.exe collect --format speedscope -o prof.nettrace -- "$(pwd -W)/test/bin/Release/net10.0/Aya.Codegen.Test.exe" scenario "$P" "${1:-walk-turn-stop}" scenario-cs.json 60 > /dev/null 2>&1
node prof.mjs prof.speedscope.json "M_exports_equivalence_scenario.play"
