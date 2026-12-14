// Office tower with a grid of windows, tinted with the building's color.

let windowCanvas = null;

function windowImage() {
  if (windowCanvas) return windowCanvas;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#2d3e55';
  ctx.fillRect(8, 10, 48, 40);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(8, 10, 20, 40);
  windowCanvas = c;
  return c;
}

export default {
  id: 'glass-tower',

  create(THREE, b) {
    const texture = (u, v) => {
      const t = new THREE.CanvasTexture(windowImage());
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(Math.max(1, Math.round(u)), Math.max(1, Math.round(v)));
      return t;
    };
    const color = new THREE.Color().setHSL(b.hue, b.sat, b.light + 0.15);
    const floors = b.h / 3.5;
    const sideX = new THREE.MeshLambertMaterial({ map: texture(b.d / 3, floors), color });
    const sideZ = new THREE.MeshLambertMaterial({ map: texture(b.w / 3, floors), color });
    const roof = new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(b.hue, b.sat, b.light * 0.6) });

    // BoxGeometry face order: +x, −x, +y, −y, +z, −z
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), [sideX, sideX, roof, roof, sideZ, sideZ]);
    mesh.position.set(b.x, b.h / 2, b.z);
    return mesh;
  },
};
