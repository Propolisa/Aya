// The input devices: the Input System's keyboard, mouse and pad read as Aya's control paths (src/input/controls.js),
// keyboard/KeyW by the key's place, gamepad/buttonSouth as the Input System names it, sticks [x, y] with up positive,
// handed to a press log once a frame.
#nullable enable
using System.Collections.Generic;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.Controls;

namespace Aya
{
    public static class UnityInput
    {
        static readonly Dictionary<Key, string> Codes = new()
        {
            [Key.Space] = "Space", [Key.Enter] = "Enter", [Key.Escape] = "Escape", [Key.Tab] = "Tab", [Key.Backspace] = "Backspace",
            [Key.UpArrow] = "ArrowUp", [Key.DownArrow] = "ArrowDown", [Key.LeftArrow] = "ArrowLeft", [Key.RightArrow] = "ArrowRight",
            [Key.Backquote] = "Backquote", [Key.Minus] = "Minus", [Key.Equals] = "Equal", [Key.LeftBracket] = "BracketLeft", [Key.RightBracket] = "BracketRight",
            [Key.Semicolon] = "Semicolon", [Key.Quote] = "Quote", [Key.Comma] = "Comma", [Key.Period] = "Period", [Key.Slash] = "Slash", [Key.Backslash] = "Backslash",
            [Key.CapsLock] = "CapsLock", [Key.Delete] = "Delete", [Key.Insert] = "Insert", [Key.Home] = "Home", [Key.End] = "End", [Key.PageUp] = "PageUp", [Key.PageDown] = "PageDown",
            [Key.LeftShift] = "ShiftLeft", [Key.RightShift] = "ShiftRight", [Key.LeftCtrl] = "ControlLeft", [Key.RightCtrl] = "ControlRight", [Key.LeftAlt] = "AltLeft", [Key.RightAlt] = "AltRight",
        };

        // a key by its place, as KeyboardEvent.code names it
        public static string? KeyPath(Key key)
        {
            string? code = key switch
            {
                >= Key.A and <= Key.Z => $"Key{key}",
                >= Key.Digit1 and <= Key.Digit0 => $"Digit{(key - Key.Digit1 + 1) % 10}",
                >= Key.F1 and <= Key.F12 => $"F{key - Key.F1 + 1}",
                _ => Codes.GetValueOrDefault(key),
            };
            return code is null ? null : $"keyboard/{code}";
        }

        // keyboard and mouse: what changed this frame
        public static void ReadKeys(IPressLog log)
        {
            if (Keyboard.current is Keyboard keyboard)
                foreach (var key in keyboard.allKeys)
                    if (KeyPath(key.keyCode) is string path)
                    {
                        if (key.wasPressedThisFrame) log.Down(path, false);
                        else if (key.wasReleasedThisFrame) log.Up(path);
                    }
            if (Mouse.current is not Mouse mouse) return;
            foreach (var (button, name) in new[] { (mouse.leftButton, "left"), (mouse.middleButton, "middle"), (mouse.rightButton, "right"), (mouse.backButton, "back"), (mouse.forwardButton, "forward") })
            {
                if (button.wasPressedThisFrame) log.Down($"mouse/{name}", false);
                else if (button.wasReleasedThisFrame) log.Up($"mouse/{name}");
            }
            var scroll = mouse.scroll.ReadValue().y;
            if (scroll != 0) log.Set("mouse/wheel", scroll > 0 ? 1 : -1);
            var delta = mouse.delta.ReadValue();
            if (delta != default) log.Move("mouse/delta", delta.x, delta.y);
        }

        // a pad as it is now
        public static void ReadPad(IPressLog log, Gamepad pad)
        {
            foreach (var (button, control) in new (ButtonControl Button, string Control)[]
            {
                (pad.buttonSouth, "buttonSouth"), (pad.buttonEast, "buttonEast"), (pad.buttonWest, "buttonWest"), (pad.buttonNorth, "buttonNorth"),
                (pad.leftShoulder, "leftShoulder"), (pad.rightShoulder, "rightShoulder"), (pad.selectButton, "select"), (pad.startButton, "start"),
                (pad.leftStickButton, "leftStickPress"), (pad.rightStickButton, "rightStickPress"), (pad.dpad.up, "dpadUp"), (pad.dpad.down, "dpadDown"),
                (pad.dpad.left, "dpadLeft"), (pad.dpad.right, "dpadRight"),
            }) log.Set($"gamepad/{control}", button.isPressed ? 1 : 0);
            log.Set("gamepad/leftTrigger", pad.leftTrigger.ReadValue());
            log.Set("gamepad/rightTrigger", pad.rightTrigger.ReadValue());
            var (left, right) = (pad.leftStick.ReadValue(), pad.rightStick.ReadValue());
            log.Set("gamepad/leftStick", left.x, left.y);
            log.Set("gamepad/rightStick", right.x, right.y);
        }
    }
}
