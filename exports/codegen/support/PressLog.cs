// The runtime's press log (src/input/devices.js pressLog) as an engine's devices write to it, and a device as the
// player reads it
using Aya.Js;

namespace Aya
{
    public interface IPressLog
    {
        void Down(string path, bool repeat);
        void Up(string path);
        void Set(string path, double value);
        void Set(string path, double x, double y);
        void Move(string path, double x, double y);
        void Clear();
    }

    public sealed class PressLog : IPressLog
    {
        public V Value { get; }
        public PressLog(V log) => Value = log;
        static V Pair(double x, double y) { var a = new JsArray(); a.Push(x); a.Push(y); return a; }

        public void Down(string path, bool repeat) => R.Invoke(Value, "down", path, repeat);
        public void Up(string path) => R.Invoke(Value, "up", path);
        public void Set(string path, double value) => R.Invoke(Value, "set", path, value);
        public void Set(string path, double x, double y) => R.Invoke(Value, "set", path, Pair(x, y));
        public void Move(string path, double x, double y) => R.Invoke(Value, "move", path, Pair(x, y));
        public void Clear() => R.Invoke(Value, "clear");

        // the device the player reads: { id, kind, frame }
        public V Device(string id, string kind)
        {
            var d = new JsObject();
            d.Define("id", id);
            d.Define("kind", kind);
            d.Define("frame", R.Invoke(Value, "frame"));
            return d;
        }
    }
}
