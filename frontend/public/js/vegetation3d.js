function seededRandom(seed) {
    return (min = 0, max = 1) => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return min + (seed / 4294967296) * (max - min);
    };
}

function barkTexture(THREE) {
    const random = seededRandom(839);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    context.fillStyle = '#a7a093';
    context.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 170; i++) {
        const x = random(0, 128);
        const y = random(-24, 128);
        const shade = Math.round(random(70, 205));
        context.strokeStyle = `rgba(${shade},${shade - 5},${shade - 12},0.52)`;
        context.lineWidth = random(0.35, 2.1);
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + random(-2, 2), y + random(5, 23));
        context.lineTo(x + random(-3, 3), y + random(25, 45));
        context.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function crownGeometry(THREE) {
    const geometry = new THREE.SphereGeometry(1, 10, 7);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const y = positions.getY(i);
        const z = positions.getZ(i);
        const ruffle = 1 + 0.13 * Math.sin(11 * x + 4 * z) * Math.cos(9 * y - 5 * z);
        positions.setXYZ(i, x * ruffle, y * ruffle, z * ruffle);
    }
    geometry.computeVertexNormals();
    return geometry;
}

function leafGeometry(THREE) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
        0, -0.55, 0,
        -0.4, -0.01, 0,
        0, 0.05, 0.14,
        0.35, 0.05, 0,
        0.04, 0.63, 0,
    ], 3));
    geometry.setIndex([0, 2, 1, 0, 3, 2, 1, 2, 4, 2, 3, 4]);
    geometry.computeVertexNormals();
    return geometry;
}

// Pemët dhe shkurret e ParkSmart3D; vendet i jep thirrësi, sipas madhësisë së parkingut.
//   trees: [x, z, lartësia, lloji 0–2] · beds: [x, z, gjerësia, thellësia, me lule]
export function addOutdoorVegetation(THREE, group, { trees, beds, leaves: density = 1 }) {
    const random = seededRandom(92618);
    const groundY = -0.15;
    const transform = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    const axis = new THREE.Vector3();
    const palette = [
        {wood: 0x9b7a56, leaves: [0x475f35, 0x587345, 0x72914e]},
        {wood: 0xbcb6a0, leaves: [0x506e3f, 0x63814a, 0x819956]},
        {wood: 0x826e58, leaves: [0x344c39, 0x45664b, 0x58724b]},
    ];
    const bark = [];
    const crowns = [];
    const foliage = [];
    const soil = [];
    const grass = [];
    const flowers = [];

    function entry(batch, color) {
        transform.updateMatrix();
        batch.push({matrix: transform.matrix.clone(), color: new THREE.Color(color)});
    }

    function scatter(batch, x, y, z, sx, sy, sz, color, tilt = 0.2) {
        transform.position.set(x, y, z);
        transform.rotation.set(random(-tilt, tilt), random(0, Math.PI * 2), random(-tilt, tilt));
        transform.scale.set(sx, sy, sz);
        entry(batch, color);
    }

    function limb(from, to, radius, color) {
        axis.subVectors(to, from);
        transform.position.addVectors(from, to).multiplyScalar(0.5);
        transform.quaternion.setFromUnitVectors(up, axis.clone().normalize());
        transform.scale.set(radius, axis.length() * 1.08, radius);
        entry(bark, color);
    }

    function cluster(x, y, z, sx, sy, sz, colors, leafCount) {
        const shade = colors[Math.floor(random(0, colors.length - 0.001))];
        scatter(crowns, x, y, z, sx, sy, sz, shade);
        for (let i = 0; i < leafCount * density; i++) {
            const angle = random(0, Math.PI * 2);
            const rise = random(-0.72, 1);
            const ring = Math.sqrt(1 - rise * rise) * random(0.83, 1.1);
            const size = random(0.12, 0.31) * Math.min(1, sx * 1.3);
            const leafColor = colors[Math.floor(random(0, colors.length - 0.001))];
            scatter(foliage, x + Math.cos(angle) * sx * ring, y + sy * rise,
                z + Math.sin(angle) * sz * ring, size, size * 1.45, size, leafColor, 2.1);
        }
    }

    function bed(x, z, width, depth) {
        scatter(soil, x, groundY + 0.02, z, width, 0.08, depth, 0x51453a, 0);
    }

    function tufts(x, z, count, radius) {
        for (let i = 0; i < count; i++) {
            const angle = random(0, Math.PI * 2);
            const spread = random(0, radius);
            const height = random(0.14, 0.32);
            scatter(grass, x + Math.sin(angle) * spread, groundY + height * 0.42,
                z + Math.cos(angle) * spread, 0.07, height, 0.1,
                i % 3 === 0 ? 0x8d8e54 : 0x65774b, 0.43);
        }
    }

    function tree(x, z, height, species) {
        const {wood, leaves} = palette[species];
        const base = new THREE.Vector3(x, groundY, z);
        const leanX = random(-0.5, 0.5);
        const leanZ = random(-0.43, 0.43);
        const shoulder = new THREE.Vector3(x + leanX * 0.55, groundY + height * 0.44, z + leanZ * 0.55);
        const top = new THREE.Vector3(x + leanX, groundY + height * 0.88, z + leanZ);
        limb(base, shoulder, height * 0.045, wood);
        limb(shoulder, top, height * 0.028, wood);
        bed(x, z, random(0.9, 1.25), 0.96);
        tufts(x, z, 14, 1.28);

        const pine = species === 2;
        const spread = height * (pine ? 0.27 : 0.32);
        const phase = random(0, Math.PI * 2);
        const branches = pine ? 12 : 8;
        cluster(top.x, groundY + height * (pine ? 0.87 : 0.77), top.z,
            spread * (pine ? 0.48 : 0.92), height * (pine ? 0.15 : 0.19),
            spread * (pine ? 0.44 : 0.76), leaves, 28);
        for (let i = 0; i < branches; i++) {
            const angle = phase + i * 2.39996 + random(-0.2, 0.2);
            const band = i / branches;
            const reach = spread * (pine ? 1 - band * 0.68 : random(0.53, 1.07));
            const stemY = height * (pine ? 0.4 + band * 0.51 : random(0.57, 0.8));
            const end = new THREE.Vector3(
                x + leanX * 0.65 + Math.cos(angle) * reach,
                groundY + stemY,
                z + leanZ * 0.65 + Math.sin(angle) * reach
            );
            const fork = shoulder.clone().lerp(top, pine ? Math.max(0, band - 0.04) : random(0.04, 0.48));
            limb(fork, end, height * random(0.0075, 0.016), wood);
            const crownSize = spread * (pine ? 0.65 - band * 0.28 : random(0.44, 0.64));
            cluster(end.x, end.y + crownSize * 0.28, end.z, crownSize,
                crownSize * (pine ? 0.43 : random(0.62, 0.98)), crownSize * random(0.76, 1.04), leaves, pine ? 16 : 22);
        }
    }

    function shrubBed(x, z, width, depth, blooms) {
        bed(x, z, width, depth);
        tufts(x, z, 26, Math.min(width, depth) + 0.24);
        for (let i = 0; i < 7; i++) {
            const offsetX = random(-width * 0.73, width * 0.73);
            const offsetZ = random(-depth * 0.65, depth * 0.65);
            const size = random(0.28, 0.61);
            const y = groundY + size * 0.58;
            cluster(x + offsetX, y, z + offsetZ, size, size * 0.7, size * 0.94,
                i % 2 ? palette[0].leaves : palette[1].leaves, 15);
            if (!blooms) continue;
            for (let j = 0; j < 6; j++) {
                scatter(flowers, x + offsetX + random(-0.38, 0.38), y + size * random(0.55, 0.86),
                    z + offsetZ + random(-0.31, 0.31), 0.037, 0.038, 0.037, j % 2 ? 0xc2ab76 : 0xcac2a7);
            }
        }
    }

    for (const [x, z, height, species] of trees) tree(x, z, height, species);
    for (const [x, z, width, depth, blooms] of beds) shrubBed(x, z, width, depth, blooms);

    function plantMesh(name, geometry, material, items, castShadow = false) {
        const mesh = new THREE.InstancedMesh(geometry, material, items.length);
        mesh.name = name;
        items.forEach(({matrix, color}, index) => {
            mesh.setMatrixAt(index, matrix);
            mesh.setColorAt(index, color);
        });
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        group.add(mesh);
    }

    const leavesMaterial = new THREE.MeshStandardMaterial({roughness: 0.95, side: THREE.DoubleSide});
    plantMesh('Trungjet dhe degët', new THREE.CylinderGeometry(0.53, 1, 1, 7),
        new THREE.MeshStandardMaterial({map: barkTexture(THREE), roughness: 0.96}), bark, true);
    plantMesh('Kurorat dhe shkurret', crownGeometry(THREE),
        new THREE.MeshStandardMaterial({roughness: 0.9}), crowns, true);
    plantMesh('Gjethet', leafGeometry(THREE), leavesMaterial, foliage);
    plantMesh('Barishtet dekorative', leafGeometry(THREE), leavesMaterial, grass);
    plantMesh('Toka e mbjellë', new THREE.CylinderGeometry(1, 1, 1, 20),
        new THREE.MeshStandardMaterial({roughness: 1, polygonOffset: true, polygonOffsetFactor: -1}), soil);
    plantMesh('Lulet', new THREE.IcosahedronGeometry(1),
        new THREE.MeshStandardMaterial({roughness: 0.8}), flowers);
}
