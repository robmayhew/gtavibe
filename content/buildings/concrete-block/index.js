// Concrete apartment block with window bands and rooftop clutter.
// Rooftop details are cosmetic: only the box footprint and height count for collision.

let bandCanvas = null;

function bandImage() {
  if (bandCanvas) return bandCanvas;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cfc8bc';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#3b3f45';
  ctx.fillRect(0, 18, 64, 26);
  ctx.fillStyle = '#b8b0a2';
  for (let x = 0; x < 64; x += 16) ctx.fillRect(x, 18, 3, 26);
  bandCanvas = c;
  return c;
}

export default {
  id: 'concrete-block',

  create(THREE, b) {
    const group = new THREE.Group();
    const texture = (u, v) => {
      const t = new THREE.CanvasTexture(bandImage());
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(Math.max(1, Math.round(u)), Math.max(1, Math.round(v)));
      return t;
    };
    // warmer tint than the glass towers
    const color = new THREE.Color().setHSL(0.08 + (b.hue - 0.55) * 0.5, 0.15, 0.55 + b.light * 0.3);
    const floors = b.h / 3;
    const sideX = new THREE.MeshLambertMaterial({ map: texture(b.d / 4, floors), color });
    const sideZ = new THREE.MeshLambertMaterial({ map: texture(b.w / 4, floors), color });
    const roof = new THREE.MeshLambertMaterial({ color: 0x5a5a58 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), [sideX, sideX, roof, roof, sideZ, sideZ]);
    body.position.set(b.x, b.h / 2, b.z);
    group.add(body);

    // rooftop: a low parapet wall, an AC unit and (on bigger roofs) a water tank
    const grey = new THREE.MeshLambertMaterial({ color: 0x8a8a86 });
    for (const [w, d, dx, dz] of [
      [b.w, 0.3, 0, b.d / 2 - 0.15], [b.w, 0.3, 0, -b.d / 2 + 0.15],
      [0.3, b.d, b.w / 2 - 0.15, 0], [0.3, b.d, -b.w / 2 + 0.15, 0],
    ]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), grey);
      wall.position.set(b.x + dx, b.h + 0.25, b.z + dz);
      group.add(wall);
    }

    const ac = new THREE.Mesh(new THREE.BoxGeometry(2, 1.2, 1.4), grey);
    ac.position.set(b.x - b.w * 0.2, b.h + 0.6, b.z + b.d * 0.2);
    group.add(ac);

    if (b.w > 12 && b.d > 12) {
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.4, 2.6, 12),
        new THREE.MeshLambertMaterial({ color: 0x6b4a32 }),
      );
      tank.position.set(b.x + b.w * 0.2, b.h + 2.6, b.z - b.d * 0.2);
      group.add(tank);
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.3, 0.15), grey);
        leg.position.set(tank.position.x + dx * 0.9, b.h + 0.65, tank.position.z + dz * 0.9);
        group.add(leg);
      }
    }
    return group;
  },
};
