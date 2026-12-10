// glTFast 6.21's signatures the Unity glue calls (Runtime/Scripts/GltfImport.cs, GameObjectInstantiator.cs), so the build
// compiles the glue against Unity's assemblies without the package (codegen/unity/Aya.Runtime.csproj). Unity itself
// compiles it against glTFast.
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

namespace GLTFast
{
    public interface IDeferAgent { }
    public interface IDownloadProvider { }
    public interface ICodeLogger { }
    public interface IGltfReadable { }
    public interface IInstantiator { }
    public class ImportSettings { }
    public class InstantiationSettings { }
    public class UninterruptedDeferAgent : IDeferAgent { }

    public class GltfImport : IGltfReadable
    {
        public GltfImport(IDownloadProvider downloadProvider = null, IDeferAgent deferAgent = null, object materialGenerator = null, ICodeLogger logger = null) { }
        public Task<bool> LoadFile(string localPath, Uri uri = null, ImportSettings importSettings = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<bool> InstantiateMainSceneAsync(IInstantiator instantiator, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    public class GameObjectInstantiator : IInstantiator
    {
        protected Dictionary<uint, GameObject> m_Nodes;
        public GameObjectInstantiator(IGltfReadable gltf, Transform parent, ICodeLogger logger = null, InstantiationSettings settings = null) { }
    }
}
