// Each generated method's JS source line, from the portable PDB's first sequence point (the #line the emitter wrote):
// "lines" prints Type.Method<TAB>file<TAB>line, the names as dotnet-trace gives them, for timeprofile.mjs
using System;
using System.IO;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;

namespace Aya.Test;
public static class Lines
{
  public static int Run()
  {
    var asm = typeof(Lines).Assembly;
    using var pdb = MetadataReaderProvider.FromPortablePdbStream(File.OpenRead(Path.ChangeExtension(asm.Location, ".pdb")));
    var reader = pdb.GetMetadataReader();
    var flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance | BindingFlags.DeclaredOnly;
    foreach (var type in asm.GetTypes())
      foreach (var m in type.GetMethods(flags))
      {
        var first = FirstLine(reader, m.MetadataToken);
        if (first != null) Console.WriteLine($"{type.FullName}.{m.Name}\t{first}");
      }
    return 0;
  }

  static string FirstLine(MetadataReader reader, int token)
  {
    var handle = MetadataTokens.MethodDebugInformationHandle(MetadataTokens.GetRowNumber(MetadataTokens.MethodDefinitionHandle(token)));
    foreach (var sp in reader.GetMethodDebugInformation(handle).GetSequencePoints())
    {
      if (sp.IsHidden) continue;
      var file = reader.GetString(reader.GetDocument(sp.Document).Name);
      return file.EndsWith(".js") ? $"{file.Replace('\\', '/')}\t{sp.StartLine}" : null;
    }
    return null;
  }
}
