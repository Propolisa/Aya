// The input devices: the Input System's keyboard, mouse and pad read as Aya's control paths (src/input/controls.js),
// keyboard/KeyW by the key's place, gamepad/buttonSouth as the Input System names it, sticks [x, y] with up positive,
// handed to a press log once a frame.
#nullable enable
using System;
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

        // (each key's path made once)
        static readonly Dictionary<Key, string?> Paths = new();
        static string? PathOf(Key key) => Paths.TryGetValue(key, out var path) ? path : Paths[key] = KeyPath(key);
        static readonly (Func<Mouse, ButtonControl> Of, string Path)[] Buttons =
        {
            ((m) => m.leftButton, "mouse/left"), ((m) => m.middleButton, "mouse/middle"), ((m) => m.rightButton, "mouse/right"),
            ((m) => m.backButton, "mouse/back"), ((m) => m.forwardButton, "mouse/forward"),
        };

        // keyboard and mouse: what changed this frame
        public static void ReadKeys(IPressLog log)
        {
            if (Keyboard.current is Keyboard keyboard)
                foreach (var key in keyboard.allKeys)
                {
                    if (!key.wasPressedThisFrame && !key.wasReleasedThisFrame) continue;
                    if (PathOf(key.keyCode) is not string path) continue;
                    if (key.wasPressedThisFrame) log.Down(path, false);
                    else log.Up(path);
                }
            if (Mouse.current is not Mouse mouse) return;
            foreach (var (of, path) in Buttons)
            {
                var button = of(mouse);
                if (button.wasPressedThisFrame) log.Down(path, false);
                else if (button.wasReleasedThisFrame) log.Up(path);
            }
            var scroll = mouse.scroll.ReadValue().y;
            if (scroll != 0) log.Set("mouse/wheel", scroll > 0 ? 1 : -1);
            var delta = mouse.delta.ReadValue();
            if (delta != default) log.Move("mouse/delta", delta.x, delta.y);
        }

        static readonly (Func<Gamepad, ButtonControl> Of, string Path)[] PadButtons =
        {
            ((p) => p.buttonSouth, "gamepad/buttonSouth"), ((p) => p.buttonEast, "gamepad/buttonEast"), ((p) => p.buttonWest, "gamepad/buttonWest"),
            ((p) => p.buttonNorth, "gamepad/buttonNorth"), ((p) => p.leftShoulder, "gamepad/leftShoulder"), ((p) => p.rightShoulder, "gamepad/rightShoulder"),
            ((p) => p.selectButton, "gamepad/select"), ((p) => p.startButton, "gamepad/start"), ((p) => p.leftStickButton, "gamepad/leftStickPress"),
            ((p) => p.rightStickButton, "gamepad/rightStickPress"), ((p) => p.dpad.up, "gamepad/dpadUp"), ((p) => p.dpad.down, "gamepad/dpadDown"),
            ((p) => p.dpad.left, "gamepad/dpadLeft"), ((p) => p.dpad.right, "gamepad/dpadRight"),
        };

        // a pad as it is now; whether a button went down this frame
        public static bool ReadPad(IPressLog log, Gamepad pad)
        {
            var pressed = false;
            foreach (var (of, path) in PadButtons)
            {
                var button = of(pad);
                log.Set(path, button.isPressed ? 1 : 0);
                pressed |= button.wasPressedThisFrame;
            }
            log.Set("gamepad/leftTrigger", pad.leftTrigger.ReadValue());
            log.Set("gamepad/rightTrigger", pad.rightTrigger.ReadValue());
            var (left, right) = (pad.leftStick.ReadValue(), pad.rightStick.ReadValue());
            log.Set("gamepad/leftStick", left.x, left.y);
            log.Set("gamepad/rightStick", right.x, right.y);
            return pressed;
        }
    }
}
