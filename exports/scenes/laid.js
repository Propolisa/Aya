// A level's GLB, as scenes.mjs writes it, loaded into a Babylon scene and laid for the World (babylonWorld): each node
// colliding as its extras say, a heightfield's grid back as the ground mesh it was. Runs in Node or a page.
export function laid(B, scene) {
  for (const m of [...scene.meshes]) {
    m.computeWorldMatrix(true);
    m.isPickable = m.metadata?.gltf?.extras?.collider === true;
    if (m.metadata?.gltf?.extras?.heightfield) heightfield(B, scene, m);
  }
}

// a loaded grid back as the ground mesh it was, for the World: each vertex's height set at its place in the grid, by
// where it lies. The loaded mesh stays to be drawn, out of the World (the ground made is not under the glTF's mirrored
// root, so the loaded material's winding would cull it).
function heightfield(B, scene, m) {
  const { size: [width, height], cells: [subdivisionsX, subdivisionsY] } = m.metadata.gltf.extras.heightfield, [cx, , cz] = m.getAbsolutePosition().asArray();
  const g = B.MeshBuilder.CreateGround(m.name, { width, height, subdivisionsX, subdivisionsY, updatable: true }, scene);
  g.position.set(cx, 0, cz); g.computeWorldMatrix(true);
  const heights = g.getVerticesData(B.VertexBuffer.PositionKind), from = m.getVerticesData(B.VertexBuffer.PositionKind), world = m.getWorldMatrix(), p = new B.Vector3();
  for (let i = 0; i < from.length; i += 3) {
    B.Vector3.TransformCoordinatesFromFloatsToRef(from[i], from[i + 1], from[i + 2], world, p);
    const col = Math.round((p.x - cx + width / 2) / width * subdivisionsX), row = Math.round(subdivisionsY - (p.z - cz + height / 2) / height * subdivisionsY);
    heights[3 * (row * (subdivisionsX + 1) + col) + 1] = p.y;
  }
  g.updateVerticesData(B.VertexBuffer.PositionKind, heights); g.refreshBoundingInfo();
  Object.assign(g, { metadata: m.metadata, isPickable: m.isPickable, isVisible: false });
  Object.assign(m, { metadata: null, isPickable: false });
}
