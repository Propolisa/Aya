#!/bin/sh
# Generate and compile: sh exports/codegen/build.sh (errors in exports/codegen/build-errors.txt)
# (generated into gen.next, then swapped in whole by swap-gen.mjs; compiled for .NET 10, then as Unity compiles it:
# C# 9 on .NET Standard 2.1, unity/Aya.Runtime.csproj)
cd "$(dirname "$0")" && node scripts.node.mjs && node generate.node.mjs gen.next && node scripts.node.mjs --check gen.next && node swap-gen.mjs \
  && for p in test unity; do (cd $p && DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 timeout 600 ../../../.tools/dotnet10/dotnet.exe build -c Release 2>&1); done \
  | grep -E " error " | sed 's/ \[C:.*//' | sort -u > build-errors.txt; wc -l < build-errors.txt
