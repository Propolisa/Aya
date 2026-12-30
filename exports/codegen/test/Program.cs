// Fuzz cases (Harness) or a scenario (Scenario), on a thread with a deep stack as JS code expects
namespace Aya.Test;
public static class Program
{
  public static int Main(string[] args)
  {
    int code = 0;
    var t = new System.Threading.Thread(() => code = args[0] == "scenario" ? Scenario.Run(args) : args[0] == "micro" ? Micro.Run(args) : args[0] == "lines" ? Lines.Run() : args[0] == "api" ? Api.Run(args) : Harness.Run(args), 256 * 1024 * 1024);
    t.Start(); t.Join();
    return code;
  }
}
