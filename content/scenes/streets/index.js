// Roads, lane markings and street lamps on the 60-unit grid (cosmetic only).

const SPACING = 60, WIDTH = 8, EXTENT = 240, LENGTH = 2 * EXTENT + 40;

export default {
  id: 'streets',

  create(THREE) {
    const group = new THREE.Group();
    const roadMat = new THREE.MeshLambertMaterial({ color: 0x2e3034 });
    const lineMat = new THREE.MeshLambertMaterial({ color: 0xd9cf9a });

    for (let k = -EXTENT; k <= EXTENT; k += SPACING) {
      const alongX = new THREE.Mesh(new THREE.PlaneGeometry(LENGTH, WIDTH), roadMat);
      alongX.rotation.x = -Math.PI / 2;
      alongX.position.set(0, 0.02, k);
      const alongZ = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, LENGTH), roadMat);
      alongZ.rotation.x = -Math.PI / 2;
      alongZ.position.set(k, 0.02, 0);
      group.add(alongX, alongZ);
    }

    // dashed center lines, skipping intersections
    const dashes = [];
    for (let k = -EXTENT; k <= EXTENT; k += SPACING) {
      for (let s = -LENGTH / 2 + 2; s < LENGTH / 2; s += 6) {
        const m = ((s % SPACING) + SPACING) % SPACING;
        const nearCross = m < WIDTH / 2 + 1 || m > SPACING - WIDTH / 2 - 1;
        if (nearCross) continue;
        dashes.push([s, k, 0], [k, s, Math.PI / 2]);
      }
    }
    const dashMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(3, 0.25), lineMat, dashes.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    dashes.forEach(([x, z, yaw], i) => {
      q.setFromEuler(e.set(-Math.PI / 2, 0, yaw));
      m.compose(p.set(x, 0.03, z), q, one);
      dashMesh.setMatrixAt(i, m);
    });
    group.add(dashMesh);

    // a lamp on one corner of every intersection, on the sidewalk outside the blocks
    const corners = [];
    for (let x = -EXTENT; x <= EXTENT; x += SPACING) {
      for (let z = -EXTENT; z <= EXTENT; z += SPACING) corners.push([x + 5, z + 5]);
    }
    const poleMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.12, 0.15, 6, 6),
      new THREE.MeshLambertMaterial({ color: 0x3c4046 }),
      corners.length,
    );
    const headMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.6, 0.25, 0.6),
      new THREE.MeshBasicMaterial({ color: 0xfff2c4 }),
      corners.length,
    );
    corners.forEach(([x, z], i) => {
      m.makeTranslation(x, 3, z);
      poleMesh.setMatrixAt(i, m);
      m.makeTranslation(x, 6.1, z);
      headMesh.setMatrixAt(i, m);
    });
    group.add(poleMesh, headMesh);

    return { object: group };
  },
};
