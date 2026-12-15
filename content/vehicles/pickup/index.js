// Pickup truck: big wheels, open bed, slower and wider turning.

export default {
  id: 'pickup',
  name: 'Pickup',
  stats: { maxSpeed: 32, accel: 13, turn: 1.6, length: 5.2, width: 2.1, height: 1.95, hp: 200 },
  colors: ['#7a1f1f', '#2c4a6e', '#d8d2c4', '#3d4a2f', '#1e1e1e', '#9c6b2f'],

  create(THREE, { color }) {
    const root = new THREE.Group();
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, m, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };

    const paint = mat(color), dark = mat('#222');
    box(2.0, 0.3, 5.0, dark, 0, 0.62, 0);                    // chassis
    box(2.1, 0.6, 1.6, paint, 0, 1.05, -1.7);                // hood
    box(2.05, 0.95, 1.7, paint, 0, 1.6, -0.25);              // cab
    box(1.9, 0.5, 0.06, mat('#1d2a36'), 0, 1.75, -1.11);     // windshield
    for (const x of [-1.03, 1.03]) box(0.04, 0.45, 1.3, mat('#1d2a36'), x, 1.78, -0.25);
    // open bed: floor and three walls
    box(2.1, 0.12, 2.2, paint, 0, 0.82, 1.5);
    box(0.1, 0.55, 2.2, paint, -1.0, 1.15, 1.5);
    box(0.1, 0.55, 2.2, paint, 1.0, 1.15, 1.5);
    box(2.1, 0.55, 0.1, paint, 0, 1.15, 2.55);
    box(2.2, 0.18, 0.2, mat('#9a9a9a'), 0, 0.62, -2.6);      // bumper

    const light = new THREE.MeshBasicMaterial({ color: '#fff6d0' });
    const tail = new THREE.MeshBasicMaterial({ color: '#d11a1a' });
    for (const x of [-0.75, 0.75]) {
      box(0.35, 0.2, 0.05, light, x, 1.12, -2.51);
      box(0.15, 0.3, 0.05, tail, x * 1.25, 1.15, 2.61);
    }

    return { object: root, update: addWheels(THREE, root, { radius: 0.48, x: 0.98, front: -1.7, back: 1.55, width: 0.4 }) };
  },
};

function addWheels(THREE, root, { radius, x, front, back, width }) {
  const geo = new THREE.CylinderGeometry(radius, radius, width, 14);
  geo.rotateZ(Math.PI / 2);
  const tire = new THREE.MeshLambertMaterial({ color: '#151515' });
  const wheels = [];
  for (const [wx, wz, steers] of [[-x, front, true], [x, front, true], [-x, back, false], [x, back, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, radius, wz);
    const spin = new THREE.Mesh(geo, tire);
    pivot.add(spin);
    root.add(pivot);
    wheels.push({ pivot, spin, steers });
  }
  return ({ dt, speed, steer }) => {
    for (const w of wheels) {
      w.spin.rotation.x -= (speed / radius) * dt;
      if (w.steers) w.pivot.rotation.y = steer * 0.45;
    }
  };
}
