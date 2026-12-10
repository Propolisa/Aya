// Reading Aya's data: the package's JSON into the generated records (Blocks, Layers, Methods), its enums by the names
// the schemas give them
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Aya.Data;

[AttributeUsage(AttributeTargets.Field)]
public sealed class NamedAttribute(string name) : Attribute
{
    public string Name { get; } = name;
}

// an enum read and written by each member's [Named] name
public sealed class NamedEnum<T> : JsonConverter<T> where T : struct, Enum
{
    static readonly Dictionary<string, T> ByName = typeof(T).GetFields(BindingFlags.Public | BindingFlags.Static)
        .ToDictionary((f) => f.GetCustomAttribute<NamedAttribute>()?.Name ?? f.Name, (f) => (T)f.GetValue(null)!);
    static readonly Dictionary<T, string> Names = ByName.ToDictionary((p) => p.Value, (p) => p.Key);

    public override T Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options) =>
        ByName.TryGetValue(reader.GetString() ?? "", out var value) ? value : default;

    public override void Write(Utf8JsonWriter writer, T value, JsonSerializerOptions options) => writer.WriteStringValue(Names[value]);
}

public static class AyaJson
{
    public static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static T Read<T>(string json) => JsonSerializer.Deserialize<T>(json, Options)!;

    public static object Read(string json, Type type) => JsonSerializer.Deserialize(json, type, Options)!;

    public static string Write(object value) => JsonSerializer.Serialize(value, value.GetType(), Options);
}
