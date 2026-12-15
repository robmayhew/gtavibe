// Delivery van: tall and slow, the heaviest steering of the lot.

export default {
  id: 'van',
  name: 'Van',
  stats: { maxSpeed: 27, accel: 10, turn: 1.5, length: 5.0, width: 2.1, height: 2.5, hp: 220 },
  colors: ['#e8e8e8', '#d8d2c4', '#2c4a6e', '#c55a11', '#3b6e3b'],

  create(THREE, { color }) {
    const root = new THREE.Group();
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, m, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };

    const paint = mat(color), glass = mat('#1d2a36');
    box(2.1, 1.95, 4.1, paint, 0, 1.5, 0.45);                // cargo box + cab
    box(2.1, 0.9, 0.9, paint, 0, 0.95, -2.05);               // nose
    const shield = box(1.9, 0.75, 0.06, glass, 0, 1.85, -1.6); // windshield
    shield.rotation.x = -0.25;
    for (const x of [-1.06, 1.06]) box(0.04, 0.6, 0.9, glass, x, 1.9, -1.05);
    box(2.12, 0.25, 4.12, mat('#cfcfcf'), 0, 1.2, 0.45);     // side stripe
    box(0.04, 1.6, 0.04, mat('#888'), 0, 1.45, 2.51);        // rear door split
    box(2.2, 0.18, 0.2, mat('#555'), 0, 0.55, -2.5);         // bumper

    const light = new THREE.MeshBasicMaterial({ color: '#fff6d0' });
    const tail = new THREE.MeshBasicMaterial({ color: '#d11a1a' });
    for (const x of [-0.75, 0.75]) {
      box(0.35, 0.2, 0.05, light, x, 1.05, -2.51);
      box(0.18, 0.4, 0.05, tail, x * 1.3, 0.95, 2.51);
    }

    return { object: root, update: addWheels(THREE, root, { radius: 0.42, x: 0.95, front: -1.65, back: 1.6, width: 0.32 }) };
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
