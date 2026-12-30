// The input devices: Godot's events and pads read as Aya's control paths (src/input/controls.js), keyboard/KeyW by the
// key's place, gamepad/buttonSouth by the standard mapping, sticks [x, y] with up positive, handed to a press log.
#nullable enable
using System.Collections.Generic;
using Godot;

namespace Aya
{
    public static class GodotInput
    {
        static readonly Dictionary<Key, string> Codes = new()
        {
            [Key.Space] = "Space", [Key.Enter] = "Enter", [Key.Escape] = "Escape", [Key.Tab] = "Tab", [Key.Backspace] = "Backspace",
            [Key.Up] = "ArrowUp", [Key.Down] = "ArrowDown", [Key.Left] = "ArrowLeft", [Key.Right] = "ArrowRight",
            [Key.Quoteleft] = "Backquote", [Key.Minus] = "Minus", [Key.Equal] = "Equal", [Key.Bracketleft] = "BracketLeft", [Key.Bracketright] = "BracketRight",
            [Key.Semicolon] = "Semicolon", [Key.Apostrophe] = "Quote", [Key.Comma] = "Comma", [Key.Period] = "Period", [Key.Slash] = "Slash", [Key.Backslash] = "Backslash",
            [Key.Capslock] = "CapsLock", [Key.Delete] = "Delete", [Key.Insert] = "Insert", [Key.Home] = "Home", [Key.End] = "End", [Key.Pageup] = "PageUp", [Key.Pagedown] = "PageDown",
        };

        // a key by its place, as KeyboardEvent.code names it
        public static string? KeyPath(InputEventKey e)
        {
            var key = e.PhysicalKeycode;
            var side = e.Location == KeyLocation.Right ? "Right" : "Left";
            string? code = key switch
            {
                >= Key.A and <= Key.Z => $"Key{(char)key}",
                >= Key.Key0 and <= Key.Key9 => $"Digit{key - Key.Key0}",
                >= Key.F1 and <= Key.F12 => $"F{key - Key.F1 + 1}",
                Key.Shift => $"Shift{side}",
                Key.Ctrl => $"Control{side}",
                Key.Alt => $"Alt{side}",
                _ => Codes.GetValueOrDefault(key),
            };
            return code is null ? null : $"keyboard/{code}";
        }

        static readonly Dictionary<MouseButton, string> Mouse = new()
        {
            [MouseButton.Left] = "left", [MouseButton.Middle] = "middle", [MouseButton.Right] = "right", [MouseButton.Xbutton1] = "back", [MouseButton.Xbutton2] = "forward",
        };

        // the standard mapping's buttons in Godot's (SDL's) names; triggers are axes in Godot
        static readonly (JoyButton Button, string Path)[] Buttons =
        {
            (JoyButton.A, "gamepad/buttonSouth"), (JoyButton.B, "gamepad/buttonEast"), (JoyButton.X, "gamepad/buttonWest"), (JoyButton.Y, "gamepad/buttonNorth"),
            (JoyButton.LeftShoulder, "gamepad/leftShoulder"), (JoyButton.RightShoulder, "gamepad/rightShoulder"), (JoyButton.Back, "gamepad/select"), (JoyButton.Start, "gamepad/start"),
            (JoyButton.LeftStick, "gamepad/leftStickPress"), (JoyButton.RightStick, "gamepad/rightStickPress"), (JoyButton.DpadUp, "gamepad/dpadUp"), (JoyButton.DpadDown, "gamepad/dpadDown"),
            (JoyButton.DpadLeft, "gamepad/dpadLeft"), (JoyButton.DpadRight, "gamepad/dpadRight"), (JoyButton.Guide, "gamepad/home"),
        };

        // keyboard and mouse, from an event as it comes
        public static void Heard(IPressLog log, InputEvent e)
        {
            switch (e)
            {
                case InputEventKey key when KeyPath(key) is string path:
                    if (key.Pressed) log.Down(path, key.Echo); else log.Up(path);
                    break;
                case InputEventMouseButton { ButtonIndex: MouseButton.WheelUp or MouseButton.WheelDown } wheel when wheel.Pressed:
                    log.Set("mouse/wheel", wheel.ButtonIndex == MouseButton.WheelUp ? 1 : -1);
                    break;
                case InputEventMouseButton button when Mouse.TryGetValue(button.ButtonIndex, out var name):
                    if (button.Pressed) log.Down($"mouse/{name}", false); else log.Up($"mouse/{name}");
                    break;
                case InputEventMouseMotion motion:
                    log.Move("mouse/delta", motion.Relative.X, -motion.Relative.Y);
                    break;
            }
        }

        // a pad as it is now, read once a frame
        public static void ReadPad(IPressLog log, int pad)
        {
            foreach (var (button, path) in Buttons) log.Set(path, Input.IsJoyButtonPressed(pad, button) ? 1 : 0);
            log.Set("gamepad/leftTrigger", Input.GetJoyAxis(pad, JoyAxis.TriggerLeft));
            log.Set("gamepad/rightTrigger", Input.GetJoyAxis(pad, JoyAxis.TriggerRight));
            log.Set("gamepad/leftStick", Input.GetJoyAxis(pad, JoyAxis.LeftX), -Input.GetJoyAxis(pad, JoyAxis.LeftY));
            log.Set("gamepad/rightStick", Input.GetJoyAxis(pad, JoyAxis.RightX), -Input.GetJoyAxis(pad, JoyAxis.RightY));
        }
    }
}
