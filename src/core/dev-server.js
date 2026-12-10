// Aya on its dev server, with what only a server has (the mocap sets, training, the Gym); false for a static Aya, as on
// GitHub Pages, and for ?backend=local, which plays one on the dev server
export const DEV_SERVER = !!import.meta.env?.DEV && new URLSearchParams(globalThis.location?.search).get('backend') !== 'local';
export const MODELS_URL = 'aya-static/models';
// a pipeline's model as the dev server built it (server/model.js); in a static Aya as trained into the Aya folder
// (data/exports/model-<id>.bin), else as it ships for the examples
export async function builtModel(pipeline) {
  if (DEV_SERVER) return fetch(`/api/model/${pipeline}`);
  const { dataRoot } = await import('../store/aya-folder.js');
  let trained = null;
  try { trained = await (await (await (await dataRoot()).getDirectoryHandle('exports')).getFileHandle(`model-${pipeline}.bin`)).getFile(); } catch {}
  return trained ? new Response(trained) : fetch(`${MODELS_URL}/${pipeline}.bin`);
}
