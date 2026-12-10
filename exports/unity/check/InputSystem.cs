// The Input System's signatures the Unity glue calls (com.unity.inputsystem: Keyboard, Mouse, Gamepad and their controls),
// so the build compiles the glue without the package, as Gltfast.cs does for glTFast
using System.Collections.Generic;
using UnityEngine;

namespace UnityEngine.InputSystem
{
    using Controls;

    public enum Key
    {
        None, Space, Enter, Tab, Backquote, Quote, Semicolon, Comma, Period, Slash, Backslash, LeftBracket, RightBracket, Minus, Equals,
        A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z,
        Digit1, Digit2, Digit3, Digit4, Digit5, Digit6, Digit7, Digit8, Digit9, Digit0,
        LeftShift, RightShift, LeftAlt, RightAlt, LeftCtrl, RightCtrl, LeftMeta, RightMeta, ContextMenu, Escape,
        LeftArrow, RightArrow, UpArrow, DownArrow, Backspace, PageDown, PageUp, Home, End, Insert, Delete, CapsLock,
        F1 = 94, F2, F3, F4, F5, F6, F7, F8, F9, F10, F11, F12,
    }

    public class InputControl { }
    public class InputDevice : InputControl { public IReadOnlyList<InputControl> allControls => null; }

    public class Keyboard : InputDevice
    {
        public static Keyboard current => null;
        public IReadOnlyList<KeyControl> allKeys => null;
        public ButtonControl anyKey => null;
    }

    public class Mouse : InputDevice
    {
        public static Mouse current => null;
        public ButtonControl leftButton, middleButton, rightButton, backButton, forwardButton;
        public Vector2Control scroll, delta;
    }

    public class Gamepad : InputDevice
    {
        public static Gamepad current => null;
        public ButtonControl buttonSouth, buttonEast, buttonWest, buttonNorth, leftShoulder, rightShoulder;
        public ButtonControl selectButton, startButton, leftStickButton, rightStickButton, leftTrigger, rightTrigger;
        public DpadControl dpad => null;
        public StickControl leftStick, rightStick;
    }
}

namespace UnityEngine.InputSystem.Controls
{
    public class ButtonControl : InputControl
    {
        public bool isPressed => false;
        public bool wasPressedThisFrame => false;
        public bool wasReleasedThisFrame => false;
        public float ReadValue() => 0;
    }
    public class KeyControl : ButtonControl { public Key keyCode => Key.None; }
    public class Vector2Control : InputControl { public Vector2 ReadValue() => default; }
    public class StickControl : Vector2Control { }
    public class DpadControl : Vector2Control { public ButtonControl up, down, left, right; }
}
