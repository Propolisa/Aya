// What the World reads off a collider beside its shape (Level.Gltf and UnityWorld's props set it): its markup tags, its
// name, and whether a trigger over it stands for a solid; and a ground mesh's heights, met as the app meets them.
#nullable enable
using UnityEngine;

namespace Aya
{
    public sealed class Marked : MonoBehaviour
    {
        public string[] Tags = new string[0];
        public string Called = "";
        public bool Solid;
    }

    public sealed class Heightfield : MonoBehaviour
    {
        public Field? Field;
    }
}
