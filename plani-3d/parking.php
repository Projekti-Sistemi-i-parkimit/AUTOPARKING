
<?php
require_once __DIR__ . '/config/database.php';
require __DIR__.'/config/sensor_timeout.php';

function e($value): string {
    return htmlspecialchars((string)$value, ENT_QUOTES, 'UTF-8');
}

$lotId = filter_input(INPUT_GET, 'id', FILTER_VALIDATE_INT) ?: 1;
$lotIds = $pdo->query('SELECT id FROM parking_lots WHERE is_active=1 ORDER BY id LIMIT 4')->fetchAll(PDO::FETCH_COLUMN);
$parkingKind = array_search($lotId, array_map('intval',$lotIds), true);
$parkingKind = $parkingKind === false ? 0 : $parkingKind; // 0=8, 1=40, 2=jashtë, 3=ndërtesë

$floorId = filter_input(INPUT_GET, 'floor', FILTER_VALIDATE_INT);

$stmt = $pdo->prepare("SELECT * FROM parking_lots WHERE id = ? AND is_active = 1");
$stmt->execute([$lotId]);
$lot = $stmt->fetch();

if (!$lot) {
    exit('Parkingu nuk u gjet.');
}

$stmt = $pdo->prepare("
    SELECT * FROM parking_floors
    WHERE lot_id = ?
    ORDER BY floor_number
");
$stmt->execute([$lotId]);
$floors = $stmt->fetchAll();

if (!$floors) {
    exit('Ky parking nuk ka kate.');
}

$selectedFloor = null;

foreach ($floors as $floor) {
    if ($floorId && (int)$floor['id'] === $floorId) {
        $selectedFloor = $floor;
        break;
    }
}

if (!$selectedFloor) {
    $selectedFloor = $floors[0];
}

$selectedFloorId = (int)$selectedFloor['id'];

/* Vendet menaxhohen nga configure_parking.php. Mos krijo vende rastësisht gjatë shikimit. */
/* Lexo vendet e parkingut. */
$stmt = $pdo->prepare("
    SELECT * FROM parking_spaces
    WHERE floor_id = ?
    ORDER BY space_code
");
$stmt->execute([$selectedFloorId]);
$spaces = $stmt->fetchAll();
// Paraqit saktësisht kapacitetin e dy parkingjeve të para, pa fshirë të dhëna nga DB.
if ($parkingKind === 0) { $spaces = array_slice($spaces, 0, 6);  }
if ($parkingKind === 1) $spaces = array_slice($spaces, 0, 40);
// Koordinata të rregullta: 8 vende (2x4), 40 vende (5x8).
$columns = $parkingKind === 0 ? 4 : 8;
foreach ($spaces as $i => &$space) {
    $col = $i % $columns; $row = intdiv($i, $columns);
    $space['position_x'] = ($col - ($columns - 1)/2) * 4.0;
    $space['position_z'] = ($row - (ceil(count($spaces)/$columns) - 1)/2) * 6.5;
}
unset($space);

$freeCount = 0;
$occupiedCount = 0;
$reservedCount = 0;

foreach ($spaces as $space) {
    if ($space['status'] === 'free') $freeCount++;
    if ($space['status'] === 'occupied') $occupiedCount++;
    if ($space['status'] === 'reserved') $reservedCount++;
}

$totalCount = count($spaces);
$hourlyRate = (float)$lot['hourly_rate'];

$viewFloors = array_slice($floors,0,4);
if ($parkingKind === 3) {
    $spaces = [];
    foreach ($viewFloors as $level => $f) {
        $stmt->execute([(int)$f['id']]);
        $rows = $stmt->fetchAll();
        foreach ($rows as $i => $row) {
            $cols = 8;
            $row['position_x'] = ($i % $cols - 3.5)*4;
            $row['position_z'] = (intdiv($i,$cols)-(ceil(count($rows)/$cols)-1)/2)*9;
            $row['level'] = $level;
            $spaces[] = $row;
        }
    }
}
$spaceData = array_map(function ($space) {
    return [
        'id' => (int)$space['id'],
        'level' => (int)($space['level'] ?? 0),
        'space_code' => $space['space_code'],
        'status' => $space['status'],
        'vehicle_model' => $space['vehicle_model'],
        'vehicle_color' => $space['vehicle_color'],
        'position_x' => (float)$space['position_x'],
        'position_z' => (float)$space['position_z']
    ];
}, $spaces);
?>
<!DOCTYPE html>
<html lang="sq">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title><?= e($lot['name']) ?> | ParkSmart 3D</title>

<script type="importmap">
{
    "imports": {
        "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js",
        "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"
    }
}
</script>

<style>
body.embedded .page {padding:0;min-height:0}
body.embedded .topbar,body.embedded .heading,body.embedded .stats,body.embedded .side {display:none!important}
body.embedded .main-grid{display:block}
body.embedded .viewer{border:0;border-radius:0}
body.embedded .viewer-header{display:flex}
body.embedded #scene{height:calc(100vh - 55px)!important;min-height:230px}
body.embedded .viewer-header,body.embedded .legend{display:none!important}
body.embedded .floor-link{padding:7px 10px;font-size:12px}
body.embedded {overflow:hidden}

* { box-sizing: border-box; }

body {
    margin: 0;
    background: #080f1e;
    color: #edf4ff;
    font-family: Arial, sans-serif;
}

.page { min-height: 100vh; padding: 24px; }

.topbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 15px;
    flex-wrap: wrap;
    margin-bottom: 22px;
}

.brand {
    font-size: 23px;
    font-weight: 800;
    letter-spacing: 1px;
}

.brand span { color: #20bfff; }

.back {
    color: #b8c8df;
    text-decoration: none;
    border: 1px solid #253751;
    padding: 11px 16px;
    border-radius: 10px;
}

.back:hover { background: #14243b; }

.heading { margin-bottom: 20px; }
.heading h1 { margin: 0 0 7px; font-size: 27px; }
.heading p { margin: 0; color: #8fa5c1; }

.stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 15px;
    margin-bottom: 20px;
}

.stat {
    background: #101c30;
    border: 1px solid #1d304b;
    padding: 18px;
    border-radius: 14px;
}

.stat small {
    color: #8fa5c1;
    display: block;
    margin-bottom: 9px;
}

.stat strong { font-size: 27px; }

.green { color: #28dc9a; }
.red { color: #ff6376; }
.yellow { color: #ffbd4a; }
.blue { color: #27baff; }

.main-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: 18px;
}

.viewer, .side {
    background: #101c30;
    border: 1px solid #1d304b;
    border-radius: 16px;
    overflow: hidden;
}

.viewer-header {
    padding: 17px 19px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    border-bottom: 1px solid #1d304b;
}

.viewer-header h2 { font-size: 17px; margin: 0; }

.tools { display: flex; gap: 8px; flex-wrap: wrap; }

button {
    color: #eaf4ff;
    background: #172943;
    border: 1px solid #2b4567;
    padding: 10px 13px;
    border-radius: 9px;
    cursor: pointer;
    font-size: 13px;
}

button:hover {
    background: #1c3b60;
    border-color: #21baff;
}

button:disabled { opacity: .45; cursor: not-allowed; }

#scene {
    height: 620px;
    width: 100%;
    position: relative;
    background: radial-gradient(ellipse at center, #142b49, #091426 75%);
    overflow: hidden;
}

#scene canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    outline: none;
}

#scene canvas:active { cursor: grabbing; }

.mouse-help {
    position: absolute;
    bottom: 13px;
    left: 13px;
    z-index: 2;
    background: rgba(5,13,27,.85);
    color: #c1d2e7;
    font-size: 11px;
    line-height: 1.8;
    padding: 9px 12px;
    border: 1px solid #294361;
    border-radius: 9px;
    pointer-events: none;
}

.loading-label {
    position: absolute;
    top: 13px;
    right: 13px;
    z-index: 3;
    background: rgba(5,13,27,.88);
    color: #76d9ff;
    font-size: 12px;
    padding: 9px 12px;
    border: 1px solid #294361;
    border-radius: 9px;
    pointer-events: none;
}

.legend {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    padding: 15px 18px;
    border-top: 1px solid #1d304b;
    color: #a9bdd7;
    font-size: 12px;
}

.legend span { display: flex; align-items: center; gap: 7px; }

.dot {
    width: 10px;
    height: 10px;
    display: inline-block;
    border-radius: 3px;
}

.side-section {
    padding: 19px;
    border-bottom: 1px solid #1d304b;
}

.side-section h3 { margin: 0 0 15px; font-size: 16px; }

.floor-list { display: flex; flex-direction: column; gap: 8px; }

.floor-link {
    display: block;
    padding: 11px 13px;
    text-decoration: none;
    color: #b7c9e1;
    background: #14243b;
    border: 1px solid transparent;
    border-radius: 9px;
    font-size: 13px;
}

.floor-link.active {
    border-color: #20bfff;
    color: #fff;
    background: #123453;
}

.detail-label { color: #8fa5c1; font-size: 12px; margin-bottom: 5px; }

.detail-value {
    font-size: 16px;
    font-weight: 700;
    margin-bottom: 14px;
}

.reserve-btn {
    width: 100%;
    background: #087fc0;
    border: 0;
    padding: 13px;
    font-weight: 700;
    margin-top: 7px;
}

.notice {
    color: #91a8c4;
    font-size: 12px;
    line-height: 1.6;
    margin-top: 10px;
}

@media(max-width:950px) {
    .main-grid { grid-template-columns: 1fr; }
    .stats { grid-template-columns: repeat(2,1fr); }
    #scene { height: 480px; }
}

@media(max-width:550px) {
    .page { padding: 12px; }
    .stats { gap: 8px; }
    .stat { padding: 13px; }
    .stat strong { font-size: 22px; }
    #scene { height: 390px; }
}
</style>
</head>

<body class="<?= isset($_GET['embed']) ? 'embedded' : '' ?>">
<div class="page">

    <div class="topbar">
        <div class="brand">PARK<span>SMART</span> 3D</div>
        <a class="back" href="index.php">← Kthehu te Dashboard</a>
    </div>

    <div class="heading">
        <h1><?= e($lot['name']) ?></h1>
        <p>Shiko parkingun në 3D, rrotullo pamjen dhe zgjedh vendin tënd.</p>
    </div>

    <div class="stats">
        <div class="stat"><small>Gjithsej vende</small><strong><?= $totalCount ?></strong></div>
        <div class="stat"><small>Vende të lira</small><strong class="green"><?= $freeCount ?></strong></div>
        <div class="stat"><small>Vende të zëna</small><strong class="red"><?= $occupiedCount ?></strong></div>
        <div class="stat"><small>Të rezervuara</small><strong class="yellow"><?= $reservedCount ?></strong></div>
    </div>

    <div class="main-grid">
        <section class="viewer">
            <div class="viewer-header">
                <h2>Modeli interaktiv 3D</h2>
                <div class="tools">
                    <button id="resetView">↻ Reset 3D</button>
                    <button id="rotateToggle">▶ Rrotullo automatikisht</button>
                </div>
            </div>

            <?php if ($parkingKind === 3): ?>
            <nav style="display:flex;gap:8px;padding:8px;justify-content:center;flex-wrap:wrap" aria-label="Zgjedh katin">
                <button type="button" class="floor-link" data-level="-1">Pamja e plotë</button>
                <?php foreach ($viewFloors as $i => $f): ?>
                <button type="button" class="floor-link" data-level="<?= $i ?>">Kati <?= $i+1 ?></button>
                <?php endforeach; ?>
            </nav>
            <?php endif; ?>
            <div id="scene">
                <div class="loading-label" id="loadingLabel">Duke ngarkuar modelet 3D...</div>
                <div class="mouse-help">
                    MAUSI:<br>
                    Klik majtas + tërhiq = Rrotullo<br>
                    Rrota e mausit = Zoom<br>
                    Klik djathtas + tërhiq = Lëviz
                </div>
            </div>

            <div class="legend">
                <span><i class="dot" style="background:#20dc9a"></i> E lirë</span>
                <span><i class="dot" style="background:#ff5368"></i> E zënë</span>
                <span><i class="dot" style="background:#ffbd4a"></i> E rezervuar</span>
            </div>
        </section>

        <aside class="side">
            <div class="side-section">
                <h3>Detajet e vendit</h3>

                <div class="detail-label">Kodi i vendit</div>
                <div class="detail-value" id="selectedCode">Zgjedh një vend</div>

                <div class="detail-label">Gjendja</div>
                <div class="detail-value" id="selectedStatus">-</div>

                <div class="detail-label">Pagesa për orë</div>
                <div class="detail-value"><?= number_format($hourlyRate, 2) ?> €</div>

                <button class="reserve-btn" id="reserveBtn" disabled>Rezervo vendin</button>
                <p class="notice" id="selectionMessage">Kliko mbi një vend në modelin 3D për t'i parë detajet.</p>
            </div>

            <div class="side-section">
                <h3>Informacion</h3>
                <div class="detail-label">Parkingu</div>
                <div class="detail-value"><?= e($lot['name']) ?></div>
                <div class="detail-label">Kati</div>
                <div class="detail-value"><?= e($selectedFloor['floor_name']) ?></div>
            </div>
        </aside>
    </div>
</div>

<script>
const parkingKind = <?= (int)$parkingKind ?>;
const levelCount = <?= count($viewFloors) ?>;
const initialLevel = <?= $floorId ? array_search($selectedFloorId,array_map('intval',array_column($viewFloors,'id')),true) : -1 ?>;
const parkingSpaces = <?= json_encode($spaceData, JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT) ?>;

const sceneElement = document.getElementById('scene');
const selectedCode = document.getElementById('selectedCode');
const selectedStatus = document.getElementById('selectedStatus');
const reserveBtn = document.getElementById('reserveBtn');
const selectionMessage = document.getElementById('selectionMessage');
const loadingLabel = document.getElementById('loadingLabel');

let selectedSpace = null;

const statusColors = {
    free: 0x20dc9a,
    occupied: 0xff5368,
    reserved: 0xffbd4a
};

const statusLabels = {
    free: 'E lirë',
    occupied: 'E zënë',
    reserved: 'E rezervuar'
};

/*
 * Këtu janë 8 modelet e tua.
 * Rruga është relative me parking.php.
 */
const carModelFiles = [
    'assets/models/cars/bugatti-eb110.glb',
    'assets/models/cars/sports_car.glb',
    'assets/models/cars/bmw_m8.glb',
    'assets/models/cars/2018_audi.glb',
    'assets/models/cars/audi_rs7.glb',
    'assets/models/cars/2023_audi.glb',
    'assets/models/cars/1983_audi.glb',
    'assets/models/cars/audi_r8.glb'
];

import('three').then(async THREE => {
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x111b2a);
    scene.fog = new THREE.Fog(0x111b2a, 55, 120);

    const camera = new THREE.PerspectiveCamera(
        43,
        sceneElement.clientWidth / sceneElement.clientHeight,
        0.1,
        300
    );

    camera.position.set(parkingKind === 1 ? 30 : 23, parkingKind === 1 ? 38 : 25, parkingKind === 1 ? 46 : 32);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(sceneElement.clientWidth, sceneElement.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    sceneElement.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.rotateSpeed = 0.8;
    controls.zoomSpeed = 0.9;
    controls.panSpeed = 0.8;
    controls.minDistance = 9;
    controls.maxDistance = 75;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.target.set(0, 0, 0);

    /* NDRIÇIMI */
    scene.add(new THREE.HemisphereLight(0xe7efff, 0x77736b, 1.45));

    const mainLight = new THREE.DirectionalLight(0xfff2dc, 2.3);
    mainLight.position.set(12, 30, 15);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.set(2048, 2048);
    mainLight.shadow.camera.left = -30;
    mainLight.shadow.camera.right = 30;
    mainLight.shadow.camera.top = 30;
    mainLight.shadow.camera.bottom = -30;
    mainLight.shadow.bias = -0.00015; mainLight.shadow.normalBias = 0.035;
    scene.add(mainLight);

    const blueLight = new THREE.PointLight(0xb9d6ff, 12, 45);
    blueLight.position.set(-15, 7, -10);
    scene.add(blueLight);

    const cyanLight = new THREE.PointLight(0xffe9ce, 12, 35);
    cyanLight.position.set(15, 7, 12);
    scene.add(cyanLight);

    // Procedural PBR textures: local, no external downloads.
    function surfaceTexture(kind, bump=false) {
        const c=document.createElement('canvas'); c.width=c.height=512;
        const g=c.getContext('2d'), im=g.createImageData(512,512);
        let seed=13579; const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
        for(let y=0;y<512;y++)for(let x=0;x<512;x++){
            const i=(y*512+x)*4, grain=(rnd()-.5)*(kind==='asphalt'?85:35);
            const cloud=8*Math.sin(x*.047)*Math.cos(y*.039)+5*Math.sin((x+y)*.13);
            const v=Math.max(0,Math.min(255,(bump?128:kind==='asphalt'?65:kind==='wall'?190:145)+grain+cloud));
            im.data[i]=v;im.data[i+1]=v;im.data[i+2]=v;im.data[i+3]=255;
        }
        g.putImageData(im,0,0);
        if(kind==='wall'){g.strokeStyle=bump?'#777':'#999';g.lineWidth=2;g.strokeRect(1,1,510,510);for(const x of [25,487])for(const y of [25,487]){g.fillStyle='#888';g.beginPath();g.arc(x,y,3,0,Math.PI*2);g.fill();}}
        const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(kind==='wall'?4:8,kind==='wall'?2:8);t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());if(!bump)t.colorSpace=THREE.SRGBColorSpace;return t;
    }
    const groundKind=parkingKind===2?'asphalt':'concrete';
    const concreteMaterial=new THREE.MeshStandardMaterial({map:surfaceTexture(groundKind),bumpMap:surfaceTexture(groundKind,true),bumpScale:.035,roughness:parkingKind===2?.94:.67,metalness:.02});
    const wallMap=surfaceTexture('wall'),wallBump=surfaceTexture('wall',true);
    const rubber=new THREE.MeshStandardMaterial({color:0x25282b,roughness:.95});
    const steel=new THREE.MeshStandardMaterial({color:0x777f85,metalness:.65,roughness:.38});
    function detail(parent,w,h,d,x,y,z,mat){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.receiveShadow=true;parent.add(m);return m;}
    const structureStart = scene.children.length;
    const floor = new THREE.Mesh(
        new THREE.BoxGeometry(parkingKind === 1 ? 42 : 34, 0.5, parkingKind === 1 ? 43 : 32),
        concreteMaterial
    );
    floor.position.y = -0.3;
    floor.receiveShadow = true;
    scene.add(floor);

    /* MURET */
    const wallMaterial = new THREE.MeshStandardMaterial({
        map:wallMap, bumpMap:wallBump, bumpScale:.045, color:0xe2ded7,
        roughness: 0.85
    });

    function makeWall(x, z, width, depth, height) {
        const wall = new THREE.Mesh(
            new THREE.BoxGeometry(width, height, depth),
            wallMaterial
        );
        wall.position.set(x, height / 2 - 0.2, z);
        wall.castShadow = true;
        wall.receiveShadow = true;
        scene.add(wall);
    }

    if (parkingKind !== 2) {
        const halfW = parkingKind === 1 ? 20.8 : 16.8;
        const halfD = parkingKind === 1 ? 21.3 : 15.8;
        makeWall(-halfW, 0, 0.5, parkingKind === 1 ? 43 : 32, 4.2);
        makeWall(halfW, 0, 0.5, parkingKind === 1 ? 43 : 32, 4.2);
        makeWall(0, -halfD, parkingKind === 1 ? 42 : 34, 0.5, 4.2);
    } else {
        scene.background = new THREE.Color(0x83b6e5);
        scene.fog = new THREE.Fog(0x83b6e5, 90, 180);
        const sun = new THREE.DirectionalLight(0xfff4db, 2);
        sun.position.set(18,35,8);scene.add(sun);
        // Parking i jashtëm: pa mure dhe tavan, me hapësirë të hapur.
    }
    if (parkingKind === 2) {
        // Pemë 3D me trungje, kurora dhe shkurre rreth parkingut të jashtëm.
        const bark = new THREE.MeshStandardMaterial({color:0x62412c,roughness:1});
        const leaves = [0x27683c,0x34864b,0x1e5736].map(color=>new THREE.MeshStandardMaterial({color,roughness:0.92}));
        for (let i=0;i<20;i++) {
            const side=i%4, step=Math.floor(i/4);
            const x=side<2?(side===0?-21:21):-17+step*8;
            const z=side<2?-17+step*8:(side===2?-21:21);
            const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.23,.34,3.2,8),bark);
            trunk.position.set(x,1.6,z);scene.add(trunk);
            const canopy=new THREE.Mesh(new THREE.SphereGeometry(1.7+(i%3)*.18,10,8),leaves[i%3]);
            canopy.position.set(x,4,z);canopy.scale.y=1.25;canopy.castShadow=true;scene.add(canopy);trunk.castShadow=true;
            for(let j=0;j<5;j++){const a=j*2.4;const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(.95,2),leaves[(i+j)%3]);crown.position.set(x+Math.cos(a)*1.05,3.7+(j%3)*.55,z+Math.sin(a)*1.05);crown.scale.y=1.15;crown.castShadow=true;scene.add(crown);}
        }
        const grassMat=new THREE.MeshStandardMaterial({color:0x3c7843,roughness:1});
        for (const x of [-22,22]) {
            const verge=new THREE.Mesh(new THREE.BoxGeometry(4,.08,53),grassMat);
            verge.position.set(x,-.23,0);scene.add(verge);
        }
    }
    if (parkingKind === 3) {
        // Struktura e ndërtesës së parkingut: shtylla dhe nivele të dukshme.
        const concrete = new THREE.MeshStandardMaterial({color:0x677589,roughness:0.88});
        // Show the selected storey as a cutaway, without slabs obscuring its spaces.
        for (const x of [-15,15]) for(const z of [-14,14]) {
            const pillar = new THREE.Mesh(new THREE.BoxGeometry(.9,4.2,.9),concrete);
            pillar.position.set(x,2.1,z);scene.add(pillar);
        }
    }

    /* KOLONAT */
    const columnPositions = [
        [-15, -12], [15, -12],
        [-15, 0], [15, 0],
        [-15, 12], [15, 12]
    ];

    const columnMaterial = new THREE.MeshStandardMaterial({
        map:wallMap, bumpMap:wallBump, bumpScale:.025, color: 0xc6c8c7,
        metalness: 0.15,
        roughness: 0.65
    });

    const yellowMaterial = new THREE.MeshStandardMaterial({
        color: 0xe3b52e,
        roughness: 0.65
    });

    if(parkingKind!==2) columnPositions.forEach(([x, z]) => {
        const column = new THREE.Mesh(
            new THREE.BoxGeometry(0.85, 4, 0.85),
            columnMaterial
        );
        column.position.set(x, 1.8, z);
        column.castShadow = true;
        column.receiveShadow = true;
        scene.add(column);

        const guard = new THREE.Mesh(
            new THREE.BoxGeometry(1.02, 0.38, 1.02),
            yellowMaterial
        );
        guard.position.set(x, 0.12, z);
        scene.add(guard);
        for(let i=0;i<3;i++) detail(scene,1.04,.12,1.04,x,.35+i*.24,z,i%2?rubber:yellowMaterial);
    });

    /* TRARËT */
    const beamMaterial = new THREE.MeshStandardMaterial({
        color: 0x536174,
        metalness: 0.35,
        roughness: 0.65
    });

    if(parkingKind!==2) for (let z = -10; z <= 10; z += 10) {
        const beam = new THREE.Mesh(
            new THREE.BoxGeometry(33, 0.25, 0.4),
            beamMaterial
        );
        beam.position.set(0, 3.95, z);
        beam.castShadow = true;
        scene.add(beam);
    }

    /* LED DHE PANELET */
    const ledMaterial = new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xcceaff,emissiveIntensity:1.5});
    const whiteLED = new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xfff4df,emissiveIntensity:2});

    function makeLED(x, y, z, length, rotation = 0) {
        const led = new THREE.Mesh(
            new THREE.BoxGeometry(length, 0.07, 0.13),
            ledMaterial
        );
        led.position.set(x, y, z);
        led.rotation.y = rotation;
        scene.add(led);
    }

    if(parkingKind!==2) makeLED(0, 3.55, -14.9, 25);
    if(parkingKind!==2) makeLED(-16.4, 3.55, 0, 25, Math.PI / 2);
    if(parkingKind!==2) makeLED(16.4, 3.55, 0, 25, Math.PI / 2);

    if(parkingKind!==2) for (let z = -10; z <= 10; z += 10) {
        for (let x = -10; x <= 10; x += 10) {
            const panel = new THREE.Mesh(
                new THREE.BoxGeometry(2.3, 0.08, 0.65),
                whiteLED
            );
            panel.position.set(x, 3.72, z);
            scene.add(panel);
            detail(scene,2.45,.12,.78,x,3.83,z,steel);

            const light = new THREE.PointLight(0xfff1db, 18, 12);
            light.position.set(x, 3.4, z);
            scene.add(light);
        }
    }

    if(parkingKind===2){
        for(const x of [-19,19])for(const z of [-12,0,12]){
            const pole=new THREE.Mesh(new THREE.CylinderGeometry(.065,.11,5.5,12),steel);pole.position.set(x,2.75,z);scene.add(pole);
            detail(scene,1.2,.12,.35,x+(x<0?.5:-.5),5.45,z,steel);
            detail(scene,.65,.045,.25,x+(x<0?.75:-.75),5.36,z,whiteLED);
        }
        for(const x of [-18,18])detail(scene,1.4,.2,32,x,-.08,0,wallMaterial);
    }
    /* VIJAT E PARKINGUT */
    const markingMaterial = new THREE.MeshStandardMaterial({
        roughness:.82, color: 0xf1f4f7
    });

    const roadLine = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.025, 29),
        new THREE.MeshBasicMaterial({ color: 0xe6e9ed })
    );
    roadLine.position.set(0, 0.015, 0);
    scene.add(roadLine);

    const levels = [];
    const pitch = 4.8;
    let currentLevel = -1;
    let flight = 0;
    function clearNavigation(){
        ++flight;
        (window.__routeArrows || []).forEach(mesh=>{scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();});
        window.__routeArrows=[];
    }
    if (parkingKind === 3) {
        const base = new THREE.Group();
        scene.children.slice(structureStart).forEach(o=>{if(!o.isLight) base.add(o);});
        const facadeMat = new THREE.MeshStandardMaterial({map:wallMap,bumpMap:wallBump,bumpScale:.025,color:0xd2d7db,roughness:.7});
        for(let i=0;i<levelCount;i++) {
            const g=base.clone(true); g.position.y=i*pitch; scene.add(g); levels.push(g);
            const beam=new THREE.Mesh(new THREE.BoxGeometry(34,.55,.65),facadeMat);beam.position.set(0,4.35,15.7);g.add(beam);
            for(let x=-14;x<=14;x+=2){detail(g,.07,1.05,.08,x,.72,15.8,steel);}
            detail(g,30,.09,.12,0,1.25,15.8,steel);
            detail(g,30,.08,.10,0,.48,15.8,steel);
            for(const x of [-16,0,16]) {const p=new THREE.Mesh(new THREE.BoxGeometry(.65,4.4,.65),facadeMat);p.position.set(x,2.1,15.7);g.add(p);}
            const c=document.createElement('canvas');c.width=256;c.height=96;const ctx=c.getContext('2d');ctx.fillStyle='#102a48';ctx.fillRect(0,0,256,96);ctx.fillStyle='#ffffff';ctx.font='bold 48px Arial';ctx.textAlign='center';ctx.fillText('KATI '+(i+1),128,64);
            const sign=new THREE.Mesh(new THREE.PlaneGeometry(5,1.5),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c)}));sign.position.set(0,3.3,16.1);g.add(sign);
            if(i<levelCount-1){const ramp=new THREE.Mesh(new THREE.BoxGeometry(3.5,.35,Math.hypot(24,pitch)),facadeMat);ramp.position.set(19,i*pitch+pitch/2,0);ramp.rotation.x=-Math.atan2(pitch,24);scene.add(ramp);ramp.userData.rampLevel=i;}
        }
        const roof=new THREE.Mesh(new THREE.BoxGeometry(34,.5,32),concreteMaterial);roof.position.y=levelCount*pitch-.3;scene.add(roof);roof.userData.roof=true;
        controls.maxDistance=150;scene.fog.far=220;
        function showLevel(n, animate=true){
            currentLevel=n; selectedSpace=null;reserveBtn.disabled=true;selectedCode.textContent='Zgjedh një vend';selectedStatus.textContent='-';
            clearNavigation();
            levels.forEach((g,i)=>g.visible=n<0||i<=n);
            scene.children.forEach(o=>{if(o.userData.roof)o.visible=n<0;if(o.userData.rampLevel!==undefined)o.visible=n<0||o.userData.rampLevel<n;});
            document.querySelectorAll('[data-level]').forEach(b=>b.classList.toggle('active',+b.dataset.level===n));
            if(window.parent!==window)window.parent.postMessage({type:'parksmart-floor'},location.origin);
            const y=n<0?levelCount*pitch/2:n*pitch;
            const end=n<0?new THREE.Vector3(49,35,60):new THREE.Vector3(26,y+32,35);
            const target=new THREE.Vector3(0,y,0),start=camera.position.clone(),old=controls.target.clone(),t0=performance.now(),id=++flight;
            function tick(now){if(id!==flight)return;const t=animate?Math.min(1,(now-t0)/850):1,k=t*t*(3-2*t);camera.position.lerpVectors(start,end,k);controls.target.lerpVectors(old,target,k);controls.update();if(t<1)requestAnimationFrame(tick);}
            tick(t0);
        }
        document.querySelectorAll('[data-level]').forEach(b=>b.addEventListener('click',()=>showLevel(+b.dataset.level)));
        window.resetBuilding=()=>showLevel(-1);
        showLevel(Number.isInteger(initialLevel)?initialLevel:-1,false);
    }

    /*
     * NGARKIMI I 8 MODELEVE GLB.
     * Modelet ngarkohen një herë dhe pastaj kopjohen
     * në vendet e zëna të parkingut.
     */
    const loader = new GLTFLoader();
    const loadedCarModels = [];

    async function loadCarModels() {
        const results = await Promise.all(
            carModelFiles.map(async (file) => {
                try {
                    const gltf = await loader.loadAsync(file);
                    console.log('Modeli u ngarkua:', file);
                    return gltf.scene;
                } catch (error) {
                    console.error('Nuk u ngarkua modeli:', file, error);
                    return null;
                }
            })
        );

        results.forEach((model, index) => {
            if (model) {
                loadedCarModels.push({
                    model: model,
                    file: carModelFiles[index]
                });
            }
        });

        return loadedCarModels;
    }

    /*
     * Përgatit modelin:
     * - e përshtat në madhësinë e vendit;
     * - e vendos në dysheme;
     * - e qendërzon në vendin e parkingut;
     * - aktivizon hijet.
     */
    
function prepareCarModel(originalModel) {
    const model = originalModel.clone(true);

    model.updateMatrixWorld(true);

    let box = new THREE.Box3().setFromObject(model);
    let size = box.getSize(new THREE.Vector3());

    if (
        size.x <= 0 ||
        size.y <= 0 ||
        size.z <= 0 ||
        !Number.isFinite(size.x + size.y + size.z)
    ) {
        console.warn('Model me dimensione të pavlefshme.');
        return null;
    }

    // Vendos gjatësinë e veturës në boshtin Z.
    if (size.x > size.z) {
        model.rotation.y += Math.PI / 2;
        model.updateMatrixWorld(true);

        box = new THREE.Box3().setFromObject(model);
        size = box.getSize(new THREE.Vector3());
    }

    // Përmasat e vendit të parkingut.
    const MAX_WIDTH = 2.15;
    const MAX_LENGTH = 4.50;

    // Normalizim sipas gjerësisë dhe gjatësisë.
    const widthScale = MAX_WIDTH / size.x;
    const lengthScale = MAX_LENGTH / size.z;

    const scale = Math.min(widthScale, lengthScale);

    model.scale.setScalar(scale);
    model.updateMatrixWorld(true);

    // Llogarit përmasat pas shkallëzimit.
    box = new THREE.Box3().setFromObject(model);

    // Qendërzo veturën.
    const center = box.getCenter(new THREE.Vector3());

    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;

    // Aktivizo hijet dhe teksturat.
    model.traverse(object => {
        if (object.isMesh) {
            object.castShadow = true;
            object.receiveShadow = true;

            if (object.material) {
                const materials = Array.isArray(object.material)
                    ? object.material
                    : [object.material];

                materials.forEach(material => {
                    if (material.map) {
                        material.map.colorSpace = THREE.SRGBColorSpace;
                    }

                    material.needsUpdate = true;
                });
            }
        }
    });

    const carGroup = new THREE.Group();
    carGroup.add(model);

    return carGroup;
}


    /*
     * Ngarkojmë modelet para se t'i vendosim në parking.
     */
    await loadCarModels();

    const failedModels = carModelFiles.length - loadedCarModels.length;

    if (loadedCarModels.length === 0) {
        loadingLabel.textContent = 'Gabim: modelet GLB nuk u ngarkuan';
        loadingLabel.style.color = '#ff8794';
    } else if (failedModels > 0) {
        loadingLabel.textContent =
            loadedCarModels.length + '/8 modele u ngarkuan';
        loadingLabel.style.color = '#ffbd4a';
    } else {
        loadingLabel.textContent = 'Të 8 modelet 3D u ngarkuan';
        loadingLabel.style.color = '#28dc9a';
    }

    /*
     * VENDPARKIMET
     */
    const clickableObjects = [];
    const spaceMeshes = [];

    let occupiedCarIndex = 0;

    parkingSpaces.forEach((space, index) => {
        const x = space.position_x;
        const z = space.position_z;
        const color = statusColors[space.status] || 0x8793a5;

        const group = new THREE.Group();
        group.position.set(x, 0, z);

        /* Platforma me ngjyrë sipas gjendjes. */
        const platform = new THREE.Mesh(
            new THREE.BoxGeometry(3.3, 0.08, 5.8),
            new THREE.MeshStandardMaterial({
                color: color,
                transparent: true,
                opacity: 0.20,
                depthWrite:false,
                roughness: 0.7
            })
        );

        platform.position.y = 0.025;
        platform.receiveShadow = true;
        platform.userData.space = space;
        group.add(platform);

        /* Vijat e bardha të vendit. */
        const lines = [
            [0, 0.085, -2.85, 3.3, 0.045, 0.07],
            [0, 0.085, 2.85, 3.3, 0.045, 0.07],
            [-1.62, 0.085, 0, 0.07, 0.045, 5.7],
            [1.62, 0.085, 0, 0.07, 0.045, 5.7]
        ];

        lines.forEach(([lx, ly, lz, sx, sy, sz]) => {
            const line = new THREE.Mesh(
                new THREE.BoxGeometry(sx, sy, sz),
                markingMaterial
            );
            line.position.set(lx, ly, lz);
            group.add(line);
        });

        /* Numri i vendit në dysheme. */
        const numberCanvas = document.createElement('canvas');
        numberCanvas.width = 256;
        numberCanvas.height = 128;

        const nctx = numberCanvas.getContext('2d');
        nctx.fillStyle = '#ffffff';
        nctx.font = 'bold 48px Arial';
        nctx.textAlign = 'center';
        nctx.fillText(space.space_code, 128, 76);

        const numberTexture = new THREE.CanvasTexture(numberCanvas);

        const numberLabel = new THREE.Mesh(
            new THREE.PlaneGeometry(1.65, 0.82),
            new THREE.MeshBasicMaterial({
                map: numberTexture,
                transparent: true,
                depthWrite: false
            })
        );

        numberLabel.rotation.x = -Math.PI / 2;
        numberLabel.position.set(0, 0.105, 2.15);
        group.add(numberLabel);
        // Low-profile rubber wheel stop, kept within the parking bay.
        detail(group,1.65,.12,.22,0,.07,-2.48,rubber);
        for(const dx of [-.5,.5])detail(group,.24,.025,.23,dx,.14,-2.48,yellowMaterial);

        /*
         * VETURAT ORIGJINALE GLB.
         * Çdo vend i zënë merr një nga 8 modelet.
         */
        if (space.status === 'occupied' && loadedCarModels.length > 0) {
            const selectedModel =
                loadedCarModels[occupiedCarIndex % loadedCarModels.length];

            const car = prepareCarModel(selectedModel.model);

            if (car) {
                car.position.set(0, 0.10, 0.15);
                group.add(car);

                occupiedCarIndex++;
            }
        }

        clickableObjects.push(platform);
        spaceMeshes.push({ platform, space });

        if(parkingKind===3) levels[space.level].add(group); else scene.add(group);
    });

    // Local driving simulation; never writes sensor or payment records.
    const driveCar = new THREE.Group();
    const playerModel = loadedCarModels.find(m=>m.file.includes('rs7')) || loadedCarModels[0];
    if(playerModel){const m=prepareCarModel(playerModel.model);if(m)driveCar.add(m);}
    if(!driveCar.children.length){detail(driveCar,2,.8,4.4,0,.65,0,new THREE.MeshStandardMaterial({color:0x2679db}));detail(driveCar,1.6,.65,2,0,1.3,0,steel);}
    const plateNumber='01-247-AB';
    const pc=document.createElement('canvas');pc.width=512;pc.height=128;const px=pc.getContext('2d');px.fillStyle='#fff';px.fillRect(0,0,512,128);px.fillStyle='#174a9c';px.fillRect(0,0,60,128);px.fillStyle='white';px.font='bold 23px Arial';px.fillText('RKS',5,100);px.fillStyle='#111';px.font='bold 65px Arial';px.textAlign='center';px.fillText(plateNumber,286,85);const pt=new THREE.CanvasTexture(pc);for(const side of [-1,1]){const plate=new THREE.Mesh(new THREE.PlaneGeometry(.62,.155),new THREE.MeshBasicMaterial({map:pt,side:THREE.DoubleSide}));plate.position.set(0,.48,side*2.25);plate.rotation.y=side<0?Math.PI:0;driveCar.add(plate);}
    const entryZ=parkingKind===1?23:18;
    const entry=new THREE.Group();scene.add(entry);
    detail(entry,12,.35,17,0,-.23,entryZ+5,concreteMaterial);
    detail(entry,.65,1.5,.65,-3.1,.75,entryZ,yellowMaterial);
    const arm=new THREE.Group();arm.position.set(-3.1,1.35,entryZ);entry.add(arm);
    const red=new THREE.MeshStandardMaterial({color:0xe22b36});const white=new THREE.MeshStandardMaterial({color:0xffffff});
    for(let i=0;i<10;i++)detail(arm,.62,.16,.18,.31+i*.62,0,0,i%2?red:white);
    detail(entry,.2,3,.2,3.5,1.5,entryZ,steel);detail(entry,.65,.35,.45,3.5,3,entryZ,steel);
    const signal=new THREE.MeshStandardMaterial({color:0xff3333,emissive:0xff2222,emissiveIntensity:1});detail(entry,.35,.4,.25,3.5,2.4,entryZ,signal);
    scene.add(driveCar);driveCar.visible=false;entry.visible=false;
    const hud=document.createElement('div');hud.style.cssText='position:absolute;top:8px;left:8px;z-index:8;background:#08172de8;padding:10px;border-radius:8px;color:white;max-width:90%;font:13px Arial';
    hud.innerHTML='<button type="button" id="driveMode">🚘 Driving Mode</button><div id="driveInfo" hidden style="margin-top:8px"><b id="driveStatus"></b><br>WASD / shigjetat · Space frenim<br><span id="driveSpeed"></span><br><button id="driveReset">Rifillo</button></div>';sceneElement.appendChild(hud);
    const modeBtn=hud.querySelector('#driveMode'),info=hud.querySelector('#driveInfo'),status=hud.querySelector('#driveStatus'),speedLabel=hud.querySelector('#driveSpeed');
    const phone=document.createElement('div');phone.style.cssText='position:absolute;right:16px;bottom:16px;width:min(290px,85%);max-height:85%;overflow:auto;z-index:20;background:#f5f7fb;color:#15233b;border:8px solid #151922;border-radius:30px;padding:14px;box-shadow:0 12px 35px #0008;font:14px Arial';phone.hidden=true;sceneElement.appendChild(phone);
    const phoneButton=document.createElement('button');phoneButton.textContent='📱 ParkSmart';phoneButton.hidden=true;hud.appendChild(phoneButton);
    let entered=false,phoneChoice=null;
    function showPhone(){if(!driving||!entered)return;velocity=0;keys.clear();phone.hidden=false;phone.innerHTML='<div style="text-align:center;font-weight:bold">ParkSmart · '+plateNumber+'</div><p>Zgjedh një vend parkimi</p><div id="phoneSpaces" style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px"></div><p id="phoneSelection">Zgjedh një vend të lirë</p><button id="phoneStart" disabled>Start Navigimi</button> <button id="phoneClose">Minimizo</button>';const grid=phone.querySelector('#phoneSpaces'),start=phone.querySelector('#phoneStart');phoneChoice=null;for(const sp of parkingSpaces.filter(s=>parkingKind!==3||s.level===0)){const b=document.createElement('button');b.textContent=sp.space_code;b.disabled=sp.status!=='free';b.style.cssText='padding:9px 2px;border:1px solid #ddd;border-radius:7px;background:'+(sp.status==='free'?'#d1fae5':sp.status==='occupied'?'#fecaca':'#fde68a');b.onclick=()=>{phoneChoice=sp;selectParkingSpace(sp);phone.querySelector('#phoneSelection').textContent='Vendi: '+sp.space_code;start.disabled=false;};grid.appendChild(b);}start.onclick=()=>{if(!phoneChoice)return;startRoute();phone.hidden=true;keys.clear();};phone.querySelector('#phoneClose').onclick=()=>{phone.hidden=true;keys.clear();};}
    phoneButton.onclick=showPhone;
    let driving=false,velocity=0,heading=Math.PI,gateState='waiting',scanTime=0,lastFrame=performance.now();const keys=new Set();
    function resetDrive(){entered=false;phone.hidden=true;phoneButton.hidden=true;clearNavigation();velocity=0;heading=Math.PI;gateState='waiting';scanTime=0;arm.rotation.z=0;driveCar.position.set(0,.08,entryZ+9);driveCar.rotation.y=heading;status.textContent='Afrohu te kamera · ANPR simulim';keys.clear();}
    function setDrive(on){driving=on;clearNavigation();controls.enabled=!on;controls.autoRotate=false;driveCar.visible=entry.visible=on;info.hidden=!on;modeBtn.textContent=on?'↩ Pamja 3D':'🚘 Driving Mode';if(on){if(parkingKind===3){document.querySelector('[data-level="0"]')?.click();++flight;driving=true;controls.enabled=false;driveCar.visible=entry.visible=true;info.hidden=false;modeBtn.textContent="↩ Pamja 3D";}resetDrive();window.focus();}else{phone.hidden=true;phoneButton.hidden=true;keys.clear();document.getElementById('resetView').click();}}
    modeBtn.onclick=()=>setDrive(!driving);hud.querySelector('#driveReset').onclick=resetDrive;
    document.querySelectorAll('[data-level]').forEach(b=>b.addEventListener('click',()=>{if(driving){driving=false;controls.enabled=true;driveCar.visible=entry.visible=false;info.hidden=true;modeBtn.textContent='🚘 Driving Mode';keys.clear();}}));
    window.addEventListener('keydown',e=>{if(!driving||!phone.hidden)return;const k=e.key.toLowerCase();if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)){e.preventDefault();keys.add(k);}});
    window.addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));window.addEventListener('blur',()=>keys.clear());
    function driveTick(now){const dt=Math.min(.05,(now-lastFrame)/1000);lastFrame=now;if(!driving||!phone.hidden)return;
      const forward=keys.has('w')||keys.has('arrowup'),back=keys.has('s')||keys.has('arrowdown');
      velocity=THREE.MathUtils.clamp(velocity+(forward?5:back?-5:0)*dt,-3,8);if(!forward&&!back)velocity*=Math.exp(-2*dt);if(keys.has(' '))velocity*=Math.exp(-12*dt);
      const steer=(keys.has('a')||keys.has('arrowleft')?1:0)-(keys.has('d')||keys.has('arrowright')?1:0);heading+=steer*velocity*.22*dt;
      const p=driveCar.position, nx=p.x+Math.sin(heading)*velocity*dt,nz=p.z+Math.cos(heading)*velocity*dt;
      const near=Math.abs(p.x)<3&&p.z>=entryZ&&p.z<entryZ+6;
      if(gateState==='waiting'&&near){gateState='scan';scanTime=now;status.textContent='Kamera po skanon targën...';}
      if(gateState==='scan'&&now-scanTime>1400){gateState=parkingSpaces.some(s=>s.status==='free'&&(parkingKind!==3||s.level===0))?'open':'denied';status.textContent=gateState==='open'?'Targa 01-247-AB · Hyrja lejohet (simulim)':'Targa 01-247-AB · Nuk ka vende të lira';}
      arm.rotation.z=THREE.MathUtils.lerp(arm.rotation.z,gateState==='open'?Math.PI/2:0,Math.min(1,dt*3));signal.color.setHex(gateState==='open'?0x22ee66:0xff3333);signal.emissive.copy(signal.color);
      const bound=parkingKind===1?19:15;const blocked=(p.z>=entryZ+2.3&&nz<entryZ+2.3&&(gateState!=='open'||arm.rotation.z<1.35||Math.abs(nx)>2))||Math.abs(nx)>bound||nz<-(parkingKind===1?19:14)||nz>entryZ+12|| (nz>entryZ-1&&Math.abs(nx)>4.5);
      const occupied=parkingSpaces.some(s=>(parkingKind!==3||s.level===0)&&s.status==='occupied'&&Math.abs(nx-s.position_x)<2&&Math.abs(nz-s.position_z)<3.4);
      if(!blocked&&!occupied){p.x=nx;p.z=nz;}else velocity=0;
      if(!entered&&gateState==='open'&&p.z<entryZ-3){entered=true;phoneButton.hidden=false;status.textContent='Mirë se vini · Zgjedh vendin në telefon';showPhone();}
      driveCar.rotation.y=heading;const behind=new THREE.Vector3(p.x-Math.sin(heading)*8,p.y+4.3,p.z-Math.cos(heading)*8);camera.position.lerp(behind,1-Math.exp(-6*dt));camera.lookAt(p.x+Math.sin(heading)*3,p.y+1,p.z+Math.cos(heading)*3);speedLabel.textContent=Math.round(Math.abs(velocity)*3.6)+' km/h';
      if(gateState==='open'&&p.z<entryZ-3&&selectedSpace&&selectedSpace.status==='free'&&(parkingKind!==3||selectedSpace.level===0)&&Math.hypot(p.x-selectedSpace.position_x,p.z-selectedSpace.position_z)<1.3&&Math.abs(velocity)<.5)status.textContent='Mbërrite te '+selectedSpace.space_code+' · simulim';
    }

    /*
     * KLIKIMI MBI VENDPARKIME
     */
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    renderer.domElement.addEventListener('click', event => {
        const rect = renderer.domElement.getBoundingClientRect();

        mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(mouse, camera);

        const hits = raycaster.intersectObjects(parkingKind===3 ? clickableObjects.filter(o=>o.userData.space.level===currentLevel) : clickableObjects);

        if (!hits.length) return;

        selectParkingSpace(hits[0].object.userData.space);
    });
    function selectParkingSpace(space){
        clearNavigation();
        selectedSpace = space;
        if (window.parent !== window) window.parent.postMessage({type:'parksmart-select',space:space.space_code,status:space.status,id:space.id,floor:parkingKind===3?space.level+1:1}, location.origin);

        selectedCode.textContent = space.space_code;
        selectedStatus.textContent =
            statusLabels[space.status] || space.status;

        selectedStatus.className = 'detail-value ' +
            (space.status === 'free' ? 'green' :
             space.status === 'occupied' ? 'red' : 'yellow');

        reserveBtn.disabled = space.status !== 'free';

        selectionMessage.textContent = space.status === 'free'
            ? 'Ky vend është i lirë. Mund të vazhdosh me rezervimin.'
            : 'Ky vend nuk mund të rezervohet aktualisht.';

        spaceMeshes.forEach(item => {
            item.platform.material.opacity =
                String(item.space.id) === String(space.id) ? 0.65 : 0.13;
        });
    }

    window.addEventListener('message', event => {
        if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'parksmart-navigate' || !selectedSpace || selectedSpace.status !== 'free' || String(event.data.spaceId) !== String(selectedSpace.id)) return;
        startRoute();
    });
    function startRoute(){
        if(!selectedSpace||selectedSpace.status!=='free')return;
        const x = Number(selectedSpace.position_x), z = Number(selectedSpace.position_z);
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        // Shigjeta që shfaqen gradualisht nga hyrja deri te vendi.
        clearNavigation();
        const navigationFlight=flight;
        const routeMaterial=new THREE.MeshBasicMaterial({color:0x00cfff,transparent:true,opacity:.9,side:THREE.DoubleSide});
        const offset=parkingKind===3?selectedSpace.level*pitch:0;
        const origin=driving?new THREE.Vector3(driveCar.position.x,.22,driveCar.position.z):new THREE.Vector3(0,offset+.22,Math.max(14,z+15));
        const destination=new THREE.Vector3(x,offset+.22,z);
        for(let j=0;j<13;j++) {
            const t=(j+1)/14,point=origin.clone().lerp(destination,t);
            const arrow=new THREE.Mesh(new THREE.ConeGeometry(.55,1.2,3),routeMaterial.clone());
            arrow.rotation.x=Math.PI/2;
            arrow.rotation.y=Math.atan2(x-origin.x,z-origin.z);
            arrow.position.copy(point);arrow.visible=false;
            scene.add(arrow);window.__routeArrows.push(arrow);
            setTimeout(()=>{if(navigationFlight===flight)arrow.visible=true},j*170);
        }
        if(driving)return;
        const start = camera.position.clone(), targetStart = controls.target.clone();
        const end = new THREE.Vector3(x+4, offset+8, z+8), targetEnd = new THREE.Vector3(x,offset,z);
        const began = performance.now();
        function step(now) {
            if(navigationFlight!==flight)return;
            const t=Math.min(1,(now-began)/1200), k=t*t*(3-2*t);
            camera.position.lerpVectors(start,end,k); controls.target.lerpVectors(targetStart,targetEnd,k);controls.update();
            if(t<1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
    }
    /* RESET KAMERA */
    document.getElementById('resetView').addEventListener('click', () => {
        if(parkingKind===3){window.resetBuilding();return;}
        camera.position.set(parkingKind === 1 ? 30 : 23, parkingKind === 1 ? 38 : 25, parkingKind === 1 ? 46 : 32);
        controls.target.set(0, 0, 0);
        controls.update();
    });

    /* RROTULLIMI AUTOMATIK */
    const rotateToggle = document.getElementById('rotateToggle');

    rotateToggle.addEventListener('click', () => {
        controls.autoRotate = !controls.autoRotate;
        controls.autoRotateSpeed = 1.2;

        rotateToggle.textContent = controls.autoRotate
            ? '⏸ Ndale rrotullimin'
            : '▶ Rrotullo automatikisht';
    });

    /* REZERVIMI */
    reserveBtn.addEventListener('click', async () => {
        if (!selectedSpace || selectedSpace.status !== 'free') return;

        const customerName = prompt('Shkruaj emrin për rezervimin:');

        if (!customerName || !customerName.trim()) return;

        reserveBtn.disabled = true;
        reserveBtn.textContent = 'Duke rezervuar...';

        try {
            const response = await fetch('api/reserve.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    space_id: selectedSpace.id,
                    customer_name: customerName.trim()
                })
            });

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(result.message || 'Rezervimi nuk u krye.');
            }

            alert(
                'REZERVIMI U KRYE ME SUKSES!\n\n' +
                'Vendi: ' + result.space_code + '\n' +
                'Kodi: ' + result.reservation_code
            );

            window.location.reload();

        } catch (error) {
            alert(error.message);
            reserveBtn.disabled = false;
            reserveBtn.textContent = 'Rezervo vendin';
        }
    });

    renderer.domElement.addEventListener('contextmenu', event => {
        event.preventDefault();
    });

    /* PËRSHTATJA E PAMJES ME MADHËSINË E EKRANIT */
    window.addEventListener('resize', () => {
        const width = sceneElement.clientWidth;
        const height = sceneElement.clientHeight;

        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
    });

    /* ANIMACIONI */
    function animate() {
        requestAnimationFrame(animate);
        if(driving)driveTick(performance.now());else {lastFrame=performance.now();controls.update();}
        renderer.render(scene, camera);
    }

    animate();

}).catch(error => {
    console.error('Gabim gjatë ngarkimit të Three.js:', error);

    loadingLabel.textContent = 'Gabim gjatë ngarkimit të 3D';
    loadingLabel.style.color = '#ff8794';

    sceneElement.insertAdjacentHTML(
        'beforeend',
        '<div style="padding:30px;color:#ff8794">' +
        'Pamja 3D nuk u ngarkua. Kontrollo internetin dhe Console.' +
        '</div>'
    );
});
</script>
</body>
</html>


