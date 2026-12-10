// .NET objects allocated by type, sampled by the runtime about every 100 KB (AYA_NET_ALLOCS=1): what hotpaths cannot see
using System;
using System.Collections.Concurrent;
using System.Diagnostics.Tracing;
using System.Linq;

namespace Aya.Test;

public sealed class NetAllocs : EventListener
{
  readonly ConcurrentDictionary<string, long> bytes = new();
  public bool On;
  protected override void OnEventSourceCreated(EventSource source)
  {
    if (source.Name == "Microsoft-Windows-DotNETRuntime") EnableEvents(source, EventLevel.Verbose, (EventKeywords)0x1);
  }
  protected override void OnEventWritten(EventWrittenEventArgs e)
  {
    if (!On || e.EventName is not string n || !n.StartsWith("GCAllocationTick")) return;
    var type = (string)e.Payload[e.PayloadNames.IndexOf("TypeName")];
    var amount = Convert.ToInt64(e.Payload[e.PayloadNames.IndexOf("AllocationAmount64")]);
    bytes.AddOrUpdate(type, amount, (_, b) => b + amount);
  }
  public void Print(int frames)
  {
    long all = bytes.Values.Sum();
    foreach (var (t, b) in bytes.OrderByDescending(kv => kv.Value).Take(25).Select(kv => (kv.Key, kv.Value)))
      Console.WriteLine($"{b / frames / 1024.0,8:F1} KB/frame {100.0 * b / all,5:F1}%  {t}");
  }
}
