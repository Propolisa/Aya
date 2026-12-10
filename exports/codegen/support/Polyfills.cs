// What the runtime needs on .NET Standard 2.1 (Unity) that newer .NET has built in, or that both lack
#if !NET5_0_OR_GREATER
namespace System.Runtime.CompilerServices
{
    internal static class IsExternalInit { }
}
#endif

namespace Aya.Js
{
    // objects compared by identity, as a JS Map compares them (ReferenceEqualityComparer from .NET 5)
    public sealed class Identity : System.Collections.Generic.IEqualityComparer<object>
    {
        public static readonly Identity Instance = new Identity();
        public new bool Equals(object a, object b) => ReferenceEquals(a, b);
        public int GetHashCode(object o) => System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(o);
    }
}
