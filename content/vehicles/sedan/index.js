// Everyday four-door sedan: balanced speed and handling.
// Faces −Z, sits on y = 0, about 4.4 long and 1.9 wide.

export default {
  id: 'sedan',
  name: 'Sedan',
  stats: { maxSpeed: 36, accel: 15, turn: 1.9, length: 4.4, width: 1.9, height: 1.5, hp: 150 },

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
    box(1.9, 0.62, 4.4, paint, 0, 0.66, 0);                 // body
    box(1.7, 0.56, 2.2, mat('#1d2a36'), 0, 1.25, 0.25);      // windows
    box(1.72, 0.08, 1.9, paint, 0, 1.56, 0.3);               // roof
    box(1.8, 0.2, 0.06, mat('#222'), 0, 0.55, -2.21);        // grille
    const light = new THREE.MeshBasicMaterial({ color: '#fff6d0' });
    const tail = new THREE.MeshBasicMaterial({ color: '#d11a1a' });
    for (const x of [-0.7, 0.7]) {
      box(0.36, 0.14, 0.05, light, x, 0.78, -2.21);
      box(0.36, 0.14, 0.05, tail, x, 0.8, 2.21);
    }

    const { wheels, update } = addWheels(THREE, root, { radius: 0.38, x: 0.88, front: -1.4, back: 1.4 });
    return { object: root, update, wheels };
  },
};

function addWheels(THREE, root, { radius, x, front, back, width = 0.3 }) {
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
  return {
    wheels,
    update({ dt, speed, steer }) {
      for (const w of wheels) {
        w.spin.rotation.x -= (speed / radius) * dt;
        if (w.steers) w.pivot.rotation.y = steer * 0.45;
      }
    },
  };
}
