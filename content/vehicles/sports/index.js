// Low sports car: fastest acceleration and top speed, sharp steering.

export default {
  id: 'sports',
  name: 'Sports car',
  stats: { maxSpeed: 50, accel: 24, turn: 2.3, length: 4.3, width: 2.0, height: 1.3, hp: 110 },
  colors: ['#d81e1e', '#f2c200', '#ff6a00', '#111111', '#e8e8e8', '#1b5fd6'],

  create(THREE, { color }) {
    const root = new THREE.Group();
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, m, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      root.add(mesh);
      return mesh;
    };

    const paint = mat(color);
    box(2.0, 0.5, 4.3, paint, 0, 0.52, 0);                   // body
    const nose = box(1.9, 0.2, 1.2, paint, 0, 0.82, -1.4);   // sloped hood
    nose.rotation.x = 0.12;
    box(1.6, 0.42, 1.7, mat('#141c24'), 0, 0.98, 0.35);      // canopy
    box(1.62, 0.06, 1.2, paint, 0, 1.2, 0.45);               // roof
    // rear spoiler
    box(1.9, 0.08, 0.4, mat('#111'), 0, 1.12, 2.0);
    for (const x of [-0.8, 0.8]) box(0.08, 0.32, 0.2, mat('#111'), x, 0.92, 2.0);
    // stripes
    box(0.25, 0.01, 4.32, mat('#ffffff'), -0.2, 0.78, 0);
    box(0.25, 0.01, 4.32, mat('#ffffff'), 0.2, 0.78, 0);

    const light = new THREE.MeshBasicMaterial({ color: '#fff6d0' });
    const tail = new THREE.MeshBasicMaterial({ color: '#ff2020' });
    for (const x of [-0.72, 0.72]) {
      box(0.4, 0.1, 0.05, light, x, 0.66, -2.16);
      box(0.5, 0.1, 0.05, tail, x, 0.68, 2.16);
    }

    return { object: root, update: addWheels(THREE, root, { radius: 0.36, x: 0.92, front: -1.35, back: 1.35, width: 0.34 }) };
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
      if (w.steers) w.pivot.rotation.y = steer * 0.4;
    }
  };
}
