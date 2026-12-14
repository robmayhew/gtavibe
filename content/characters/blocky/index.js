// A simple blocky humanoid used for players and all NPC types.
// The model faces −Z, stands on y = 0, and is about 2.2 units tall.

export default {
  id: 'blocky',
  appliesTo: ['player', 'thug', 'guard', 'civilian'],

  create(THREE, { kind, type, color }) {
    const outfit = kind === 'player' ? color : type === 'thug' ? '#6e1f1f' : type === 'guard' ? '#22345e' : color;
    const pants = type === 'guard' ? '#151c30' : type === 'thug' ? '#1e1e1e' : '#34405c';
    const skin = '#d9a87c';
    const armed = kind === 'player' || type === 'thug' || type === 'guard';

    const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    const root = new THREE.Group();

    // limbs hang from a pivot so they can swing
    const limb = (w, h, d, m, x, y) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const mesh = box(w, h, d, m);
      mesh.position.y = -h / 2;
      pivot.add(mesh);
      root.add(pivot);
      return pivot;
    };

    const pantsMat = mat(pants), outfitMat = mat(outfit), skinMat = mat(skin);
    const legL = limb(0.27, 0.9, 0.3, pantsMat, -0.17, 0.9);
    const legR = limb(0.27, 0.9, 0.3, pantsMat, 0.17, 0.9);
    const torso = box(0.72, 0.82, 0.4, outfitMat);
    torso.position.y = 1.31;
    root.add(torso);
    const head = box(0.42, 0.42, 0.42, skinMat);
    head.position.y = 1.94;
    root.add(head);

    // eyes on the front (−Z) so you can tell which way it faces
    const eyeMat = mat('#1a1a1a');
    for (const x of [-0.09, 0.09]) {
      const eye = box(0.06, 0.06, 0.02, eyeMat);
      eye.position.set(x, 1.98, -0.215);
      root.add(eye);
    }

    if (type === 'guard') {
      const cap = box(0.46, 0.12, 0.52, mat('#0f1730'));
      cap.position.set(0, 2.19, -0.04);
      root.add(cap);
    } else if (type === 'thug') {
      const beanie = box(0.44, 0.16, 0.44, mat('#2b2b2b'));
      beanie.position.y = 2.2;
      root.add(beanie);
    }

    const armL = limb(0.2, 0.76, 0.22, outfitMat, -0.47, 1.69);
    const armR = limb(0.2, 0.76, 0.22, outfitMat, 0.47, 1.69);
    if (armed) {
      const gun = box(0.09, 0.5, 0.15, mat('#151515'));
      gun.position.set(0, -0.85, 0);
      armR.add(gun);
    }

    let phase = 0;
    return {
      object: root,
      update({ anim, dt, alive }) {
        const speed = anim === 2 ? 13 : anim === 1 ? 8 : 0;
        const amp = anim === 2 ? 0.9 : anim === 1 ? 0.55 : 0;
        phase = speed ? phase + dt * speed : 0;
        const swing = Math.sin(phase) * amp;
        legL.rotation.x = swing;
        legR.rotation.x = -swing;
        armL.rotation.x = -swing * 0.8;
        // armed characters hold the gun forward
        armR.rotation.x = armed && alive ? 1.45 : swing * 0.8;
      },
    };
  },
};
