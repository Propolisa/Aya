// The controls overlay, drawn from the runtime's data as the app draws it: the play behind blurred, the device in hand's
// picture (src/input/device-pictures.js, player.picture) with its bound keys lit, its buttons called out and its wheel as
// a ring, and a hint in the corner naming the control that opens it (src/input/controls-of.js, player.controls). Pads'
// pictures and glyphs are Kenney's Input Prompts (CC0), read from the package's prompts/.
using System;
using System.Collections.Generic;
using System.Linq;
using Aya.Js;
using Godot;

namespace Aya.Demo
{
    public partial class ControlsOverlay : CanvasLayer
    {
        const string Blur = @"shader_type canvas_item;
uniform sampler2D screen : hint_screen_texture, filter_linear_mipmap;
void fragment() { COLOR = vec4(mix(textureLod(screen, SCREEN_UV, 3.5).rgb, vec3(0.04, 0.055, 0.086), 0.5), 1.0); }";
        internal static readonly Color Text = new(0.95f, 0.96f, 0.98f), Muted = new(0.88f, 0.91f, 0.96f, 0.6f), Accent = new(0.13f, 0.89f, 0.6f),
            Raised = new(0.12f, 0.15f, 0.21f, 0.75f), Back = new(0.04f, 0.055f, 0.086f, 0.75f), Keycap = new(0.86f, 0.88f, 0.92f), KeyText = new(0.1f, 0.12f, 0.16f);
        static readonly Dictionary<string, string> Devices = new() { ["keyboard"] = "Keyboard and Mouse", ["gamepad"] = "Gamepad", ["touch"] = "Touch" };
        Control? shown, hint;

        public bool Open => shown is not null;

        // pictureIn: a device's picture laid out for a room ({ width, height, text } in pixels)
        public void Show(V controls, Func<V, V> pictureIn)
        {
            Close();
            shown = new Control();
            shown.SetAnchorsPreset(Control.LayoutPreset.FullRect);
            var blur = new ColorRect { Material = new ShaderMaterial { Shader = new Shader { Code = Blur } } };
            blur.SetAnchorsPreset(Control.LayoutPreset.FullRect);
            shown.AddChild(blur);
            var margin = new MarginContainer();
            margin.SetAnchorsPreset(Control.LayoutPreset.FullRect);
            foreach (var side in new[] { "left", "right", "top", "bottom" }) margin.AddThemeConstantOverride($"margin_{side}", 24);
            var page = new VBoxContainer();
            page.AddThemeConstantOverride("separation", 16);
            page.AddChild(Header(controls));
            var scroll = new ScrollContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill };
            scroll.AddChild(new DevicePicture(pictureIn, scroll));
            page.AddChild(scroll);
            margin.AddChild(page);
            shown.AddChild(margin);
            AddChild(shown);
        }

        public void Close()
        {
            shown?.QueueFree();
            shown = null;
        }

        // the corner hint: the control that opens the overlay, on the device in hand; none while it shows
        public void Hint(V controls)
        {
            hint?.QueueFree();
            var opener = Opener(controls);
            hint = opener.IsUndefined ? null : Pill(Row(opener, Text, "Controls"), Back, 14);
            if (hint is null) return;
            hint.SetAnchorsPreset(Control.LayoutPreset.BottomRight);
            hint.GrowHorizontal = hint.GrowVertical = Control.GrowDirection.Begin;
            hint.Position -= new Vector2(12, 12);
            AddChild(hint);
        }

        public override void _Process(double dt)
        {
            if (hint is not null) hint.Visible = !Open;
        }

        static V Opener(V controls) => R.Iter(R.Get(controls, "groups")).SelectMany((g) => R.Iter(R.Get(g, "rows"))).Where((r) => R.Str(R.Get(r, "action")) == "controls")
            .Select((r) => R.Iter(R.Get(R.Get(r, "bindings"), R.Str(R.Get(R.Get(controls, "devices"), 0)))).FirstOrDefault()).FirstOrDefault((b) => !b.IsUndefined);

        Control Header(V controls)
        {
            var header = new HFlowContainer();
            header.AddThemeConstantOverride("h_separation", 16);
            header.AddThemeConstantOverride("v_separation", 8);
            header.AddChild(Label("Controls", Text, 22));
            var devices = R.Iter(R.Get(controls, "devices")).Select(R.Str).ToArray();
            for (var k = 0; k < devices.Length; k++) header.AddChild(Label(Devices.GetValueOrDefault(devices[k], devices[k]), k == 0 ? Accent : Muted, 14));
            header.AddChild(new Control { SizeFlagsHorizontal = Control.SizeFlags.ExpandFill });
            if (!Opener(controls).IsUndefined) header.AddChild(Row(Opener(controls), Muted, "Close"));
            return header;
        }

        // a binding's controls as keycaps, then a word
        static Control Row(V binding, Color colour, string word)
        {
            var row = new HBoxContainer();
            row.AddChild(Entry(binding, 13));
            row.AddChild(Label(word, colour, 13));
            return row;
        }

        static Control Entry(V entry, int size)
        {
            var row = new HBoxContainer();
            foreach (var name in R.Iter(R.Get(entry, "names"))) row.AddChild(Pill(Label(R.Str(name), KeyText, size), Keycap, 5, 6));
            return row;
        }

        static PanelContainer Pill(Control inside, Color colour, int radius, int pad = 10)
        {
            var box = new StyleBoxFlat { BgColor = colour, ContentMarginLeft = pad, ContentMarginRight = pad, ContentMarginTop = pad / 3f, ContentMarginBottom = pad / 3f };
            box.SetCornerRadiusAll(radius);
            var panel = new PanelContainer();
            panel.AddThemeStyleboxOverride("panel", box);
            panel.AddChild(inside);
            return panel;
        }

        static Label Label(string text, Color colour, int size)
        {
            var label = new Label { Text = text, VerticalAlignment = VerticalAlignment.Center };
            label.AddThemeColorOverride("font_color", colour);
            label.AddThemeFontSizeOverride("font_size", size);
            return label;
        }
    }

    // a device's picture drawn from its data, laid out for the room it scrolls in, scaled to fit or larger to keep its
    // labels 12 px, and centred: Kenney's picture or the screen's frame, the shapes, the callouts, then the wheel
    public partial class DevicePicture(Func<V, V> pictureIn, ScrollContainer room) : Control
    {
        const float Least = 12;
        V picture = pictureIn(Room(new Vector2(1280, 600)));
        float k = 1;

        static V Room(Vector2 size)
        {
            var room = new JsObject();
            room.Define("width", size.X);
            room.Define("height", size.Y);
            room.Define("text", Least);
            return room;
        }

        public override void _Ready() => room.Resized += Lay;

        void Lay()
        {
            picture = pictureIn(Room(room.Size));
            var size = R.Get(picture, "size");
            var wh = new Vector2((float)R.Num(R.Get(size, 0)), (float)R.Num(R.Get(size, 1)));
            k = Mathf.Max(Mathf.Min(room.Size.X / wh.X, room.Size.Y / wh.Y), (float)R.Num(R.Get(picture, "least")));
            CustomMinimumSize = new Vector2(Mathf.Max(wh.X * k, room.Size.X), Mathf.Max(wh.Y * k, room.Size.Y));
            QueueRedraw();
        }

        static readonly Dictionary<string, Texture2D?> Textures = new();
        // where the Kenney files are: the package's prompts/
        public static string Prompts = "res://demo/package/prompts";

        public override void _Draw()
        {
            var font = ThemeDB.FallbackFont;
            var size = R.Get(picture, "size");
            var w = (float)R.Num(R.Get(size, 0));
            var h = (float)R.Num(R.Get(size, 1));
            var at = (Size - new Vector2(w, h) * k) / 2;
            Vector2 P(V xy) => at + new Vector2((float)R.Num(R.Get(xy, 0)), (float)R.Num(R.Get(xy, 1))) * k;
            Rect2 Box(V r) => new(P(r), new Vector2((float)R.Num(R.Get(r, 2)), (float)R.Num(R.Get(r, 3))) * k);
            var device = R.Str(R.Get(picture, "device"));
            var unit = k * (device == "keyboard" ? 1 : device == "touch" ? 100 : 5.5f);
            var image = R.Get(picture, "image");
            if (!image.IsNullish)
            {
                var name = R.Str(R.Get(image, "name"));
                if (name == "") DrawRect(Box(R.Get(image, "rect")), ControlsOverlay.Back);
                else if (Texture(name, k) is Texture2D t) DrawTextureRect(t, Box(R.Get(image, "rect")), false, new Color(1, 1, 1, 0.9f));
            }
            foreach (var s in R.Iter(R.Get(picture, "shapes")))
            {
                var box = Box(R.Get(s, "rect")).Grow(-unit * 0.04f);
                var lit = R.Truthy(R.Get(s, "lit"));
                var kind = R.Str(R.Get(s, "kind"));
                var fill = lit ? new Color(ControlsOverlay.Accent, 0.3f) : kind == "note" ? Colors.Transparent : ControlsOverlay.Raised;
                if (kind == "round") DrawCircle(box.GetCenter(), box.Size.X / 2, fill);
                else DrawStyleBox(Cap(fill, lit ? ControlsOverlay.Accent : Colors.Transparent, kind == "body" ? box.Size.X / 2 : unit * 0.12f), box);
                var text = R.Str(R.Get(s, "text"));
                var round = kind == "round";
                if (text != "" && kind != "note") DrawString(font, new Vector2(box.Position.X + (round ? 0 : unit * 0.1f), box.Position.Y + (round ? box.Size.Y * 0.35f : unit * 0.28f)), text, round ? HorizontalAlignment.Center : HorizontalAlignment.Left, round ? box.Size.X : -1, (int)(unit * 0.2f), lit ? ControlsOverlay.Text : ControlsOverlay.Muted);
                var label = R.Str(R.Get(s, "label"));
                var width = Mathf.Max(box.Size.X, unit);
                if (lit) DrawString(font, P(R.Get(s, "labelAt")) - new Vector2(width / 2, 0), kind == "note" ? $"{text}: {label}" : label, HorizontalAlignment.Center, width, (int)(unit * 0.17f), ControlsOverlay.Text);
            }
            foreach (var c in R.Iter(R.Get(picture, "callouts")))
            {
                var to = P(R.Get(c, "to"));
                var left = R.Str(R.Get(c, "side")) == "left";
                if (!R.Get(c, "from").IsNullish)
                {
                    var from = P(R.Get(c, "from"));
                    DrawLine(from, to, new Color(ControlsOverlay.Accent, 0.7f), 1.5f, true);
                    DrawCircle(from, 0.7f * k, ControlsOverlay.Accent);
                }
                var glyph = 5 * k;
                if (Texture(R.Str(R.Get(c, "glyph")), glyph / 64) is Texture2D g) DrawTextureRect(g, new Rect2(new Vector2(left ? to.X - glyph : to.X, to.Y - glyph / 2), new Vector2(glyph, glyph)), false);
                var width = 60 * k;
                DrawString(font, new Vector2(left ? to.X - glyph - k - width : to.X + glyph + k, to.Y + k), R.Str(R.Get(c, "label")), left ? HorizontalAlignment.Right : HorizontalAlignment.Left, width, (int)(2.8f * k), ControlsOverlay.Text);
            }
            var wheel = R.Get(picture, "wheel");
            if (wheel.IsNullish) return;
            var words = (int)(R.Num(R.Get(picture, "text")) * k);
            var centre = P(R.Get(wheel, "centre"));
            var r = (float)R.Num(R.Get(wheel, "radius")) * k;
            DrawCircle(centre, r, ControlsOverlay.Raised);
            DrawCircle(centre, r * 0.4f, ControlsOverlay.Back);
            foreach (var slot in R.Iter(R.Get(wheel, "slots")))
            {
                var a = Mathf.DegToRad((float)R.Num(R.Get(slot, "angle")));
                var place = centre + new Vector2(Mathf.Sin(a), -Mathf.Cos(a)) * r * 0.72f;
                DrawString(font, place + new Vector2(-r * 0.3f, r * 0.04f), R.Str(R.Get(slot, "label")), HorizontalAlignment.Center, r * 0.6f, words, ControlsOverlay.Text);
            }
            var how = R.Get(wheel, "how");
            string Names(string what) => string.Join(" ", R.Iter(R.Get(R.Get(how, what), "names")).Select(R.Str));
            DrawString(font, centre + new Vector2(-r * 1.5f, r * 1.22f), $"Hold {Names("open")}, point {Names("point")}", HorizontalAlignment.Center, r * 3, words, ControlsOverlay.Muted);
        }

        static StyleBoxFlat Cap(Color fill, Color edge, float radius)
        {
            var cap = new StyleBoxFlat { BgColor = fill, BorderColor = edge, AntiAliasing = true };
            cap.SetBorderWidthAll(1);
            cap.SetCornerRadiusAll((int)radius);
            return cap;
        }

        public override void _Notification(int what)
        {
            if (what == NotificationResized) QueueRedraw();
        }

        // a Kenney picture by name, from its SVG in the package drawn at the scale it shows (64 units square)
        static Texture2D? Texture(string name, float scale)
        {
            var key = $"{name} {Mathf.CeilToInt(scale)}";
            if (Textures.TryGetValue(key, out var t)) return t;
            var file = ProjectSettings.GlobalizePath($"{Prompts}/{name}.svg");
            var image = new Image();
            return Textures[key] = FileAccess.FileExists(file) && image.LoadSvgFromString(FileAccess.GetFileAsString(file), Mathf.Max(1, Mathf.CeilToInt(scale))) == Error.Ok ? ImageTexture.CreateFromImage(image) : null;
        }
    }
}
