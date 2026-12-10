#!/bin/sh
# Hello's scenario on the generated C# and on Node, compared: sh exports/codegen/bench.sh [scenario] [repeats]
cd "$(dirname "$0")"
export DOTNET_ROOT="$(cd ../../.tools/dotnet10 && pwd -W)"
S=${1:-walk-turn-stop}; N=${2:-10}; P="$(cd ../../data/exports/packages/${PKG:-try-godot}/mannequin && pwd -W)/"
./test/bin/Release/net10.0/Aya.Codegen.Test.exe scenario "$P" "$S" scenario-cs.json "$N" && (cd ../equivalence && node node.mjs "file:///$P" "$S" ../codegen/scenario-node.json && node compare.mjs ../codegen/scenario-node.json ../codegen/scenario-cs.json)
