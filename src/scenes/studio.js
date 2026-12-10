// The studio, the holodeck the obstacle tests drive: a wireframe floor with a hill, three boxes of rising height and two
// barriers in a line, three taller blocks beside them, and two chairs.
const hill = (x, z) => 1.4 * Math.exp(-((x - 5) ** 2 + (z - 9) ** 2) / 20);

export const studio = {
  id: 'studio', name: 'Studio', describe: 'A wireframe floor with boxes of rising height, barriers and blocks in lines', look: 'studio',
  extent: 30, start: [-3, 0, 1], terrain: hill, cell: () => 0.5,
  build({ box, chair }) {
    for (const [z, h] of [[4, 0.3], [7, 0.6], [10, 0.9]]) box(-3, z, 1.2, 1.2, h);
    box(-3, 14, 1.4, 0.4, 0.5); box(-3, 18, 1.4, 0.4, 0.9);
    for (const [z, h] of [[4, 1.2], [9, 1.6], [14, 2]]) box(-9, z, 1.2, 1.2, h);
    chair(0.5, 1.5, -Math.PI / 2); chair(0.5, 3, -Math.PI / 2);
  },
};
