// A Character loaded as a game streams its assets: a package read ahead, as a level load does, and its move data made a
// few ms a frame while it waits hidden, so a Character joining mid-game never stalls a frame.
using System.Diagnostics;
using Aya.Api;

namespace Aya.Js
{
  public static class Loading
  {
    /** The package at `base` (a URL folder) read and its model's move data made now: Characters on that model start at once. */
    public static void Preload(string @base) => Character.Load(@base).Prepare();

    /** At most `ms` of the Character's move data made; whether any is left. */
    public static bool Prepare(Character character, double ms)
    {
      var watch = Stopwatch.StartNew();
      return R.Truthy(R.Invoke(character.Raw, "prepare", R.Fn("until", () => (V)(watch.Elapsed.TotalMilliseconds > ms))));
    }
  }
}
