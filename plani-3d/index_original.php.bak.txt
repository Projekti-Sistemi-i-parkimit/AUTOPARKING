
<?php
require_once __DIR__ . '/config/database.php';

try {
    $stmt = $pdo->query("
        SELECT
            pl.id,
            pl.name,
            pl.type,
            pl.hourly_rate,
            COUNT(ps.id) AS total_spaces,
            COALESCE(SUM(ps.status = 'free'), 0) AS free_spaces,
            COALESCE(SUM(ps.status = 'occupied'), 0) AS occupied_spaces,
            COALESCE(SUM(ps.status = 'reserved'), 0) AS reserved_spaces
        FROM parking_lots pl
        LEFT JOIN parking_floors pf ON pf.lot_id = pl.id
        LEFT JOIN parking_spaces ps ON ps.floor_id = pf.id
        WHERE pl.is_active = 1
        GROUP BY pl.id
        ORDER BY pl.id
    ");

    $parkings = $stmt->fetchAll();
} catch (PDOException $e) {
    $parkings = [];
}

$totalParking = count($parkings);
$totalSpaces = array_sum(array_column($parkings, 'total_spaces'));
$totalFree = array_sum(array_column($parkings, 'free_spaces'));
$totalOccupied = array_sum(array_column($parkings, 'occupied_spaces'));

function e($value): string {
    return htmlspecialchars((string)$value, ENT_QUOTES, 'UTF-8');
}
?>
<!DOCTYPE html>
<html lang="sq">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>ParkSmart 3D | Smart Parking System</title>

<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/css/style.css">
</head>

<body>

<div class="app">

    <aside class="sidebar">
        <div class="brand">
            <div class="brand-icon">P</div>
            <div>
                <h2>ParkSmart<span>3D</span></h2>
                <small>SMART PARKING SYSTEM</small>
            </div>
        </div>

        <div class="menu-label">MENU KRYESORE</div>

        <nav>
            <a class="nav-link active" href="index.php">
                <span>▦</span> Dashboard
            </a>
            <a class="nav-link" href="#parkings">
                <span>▣</span> Parkingjet
            </a>
            <a class="nav-link" href="#map-section">
                <span>⌖</span> Harta 3D
            </a>
            <a class="nav-link" href="#reservations">
                <span>▤</span> Rezervimet
            </a>
            <a class="nav-link" href="#payments">
                <span>€</span> Pagesat
            </a>
            <a class="nav-link" href="scan.php">
                <span>▦</span> QR Scanner
            </a>
        </nav>

        <div class="sidebar-bottom">
            <div class="system-status">
                <span class="online-dot"></span>
                <div>
                    <strong>Sistemi aktiv</strong>
                    <small>Simulim 3D online</small>
                </div>
            </div>
            <a class="nav-link" href="#settings">
                <span>⚙</span> Cilësimet
            </a>
        </div>
    </aside>

    <main class="main">

        <header class="topbar">
            <div>
                <div class="breadcrumb">ParkSmart / <span>Dashboard</span></div>
                <h1>Parking Dashboard</h1>
                <p>Menaxho dhe kontrollo parkingjet në kohë reale.</p>
            </div>

            <div class="top-actions">
                <div class="live-indicator">
                    <span class="online-dot"></span> LIVE SIMULATION
                </div>
                <button class="icon-button" title="Njoftimet">♧</button>
                <div class="avatar">PS</div>
            </div>
        </header>

        <section class="stats">

            <div class="stat-card">
                <div class="stat-top">
                    <span>Parkingje aktive</span>
                    <span class="stat-icon blue">▣</span>
                </div>
                <strong><?= $totalParking ?></strong>
                <small>Lokacione parkimi</small>
            </div>

            <div class="stat-card">
                <div class="stat-top">
                    <span>Gjithsej vende</span>
                    <span class="stat-icon purple">▦</span>
                </div>
                <strong><?= $totalSpaces ?></strong>
                <small>Vende të regjistruara</small>
            </div>

            <div class="stat-card">
                <div class="stat-top">
                    <span>Vende të lira</span>
                    <span class="stat-icon green">✓</span>
                </div>
                <strong><?= $totalFree ?></strong>
                <small>Gati për rezervim</small>
            </div>

            <div class="stat-card">
                <div class="stat-top">
                    <span>Vende të zëna</span>
                    <span class="stat-icon red">▣</span>
                </div>
                <strong><?= $totalOccupied ?></strong>
                <small>Aktualisht të zëna</small>
            </div>

        </section>

        <section class="parking-section" id="parkings">
            <div class="section-heading">
                <div>
                    <h2>Parkingjet e mia</h2>
                    <p>Zgjedh parkingun për të parë hartën 3D.</p>
                </div>
                <span class="live-tag">● STATUSI AKTUAL</span>
            </div>

            <div class="parking-grid">
                <?php foreach ($parkings as $parking): ?>
                    <article class="parking-card">
                        <div class="parking-visual">
                            <div class="visual-glow"></div>
                            <div class="garage-icon">▤</div>
                            <span class="visual-label">3D PARKING</span>
                        </div>

                        <div class="parking-info">
                            <div class="parking-title">
                                <h3><?= e($parking['name']) ?></h3>
                                <span class="parking-dot"></span>
                            </div>

                            <p>
                                <?php
                                $types = [
                                    'underground' => 'Parking nëntokësor',
                                    'outdoor' => 'Parking i jashtëm',
                                    'multi_storey' => 'Parking shumëkatësh'
                                ];
                                echo e($types[$parking['type']] ?? 'Parking');
                                ?>
                            </p>

                            <div class="parking-numbers">
                                <div>
                                    <strong><?= (int)$parking['free_spaces'] ?></strong>
                                    <small>Të lira</small>
                                </div>
                                <div>
                                    <strong><?= (int)$parking['occupied_spaces'] ?></strong>
                                    <small>Të zëna</small>
                                </div>
                                <div>
                                    <strong><?= (int)$parking['total_spaces'] ?></strong>
                                    <small>Gjithsej</small>
                                </div>
                            </div>

                            <div class="parking-footer">
                                <span>€<?= number_format((float)$parking['hourly_rate'], 2) ?>/orë</span>
                                <a href="parking.php?id=<?= (int)$parking['id'] ?>">
                                    Hape parkingun →
                                </a>
                            </div>
                        </div>
                    </article>
                <?php endforeach; ?>
            </div>
        </section>

        <section class="workspace" id="map-section">
            <div class="workspace-heading">
                <div>
                    <h2>Parking 3D Visualization</h2>
                    <p>Harta interaktive e parkingut</p>
                </div>
                <span class="live-tag">3D ENGINE</span>
            </div>

            <div class="map-placeholder">
                <div class="map-center">
                    <div class="map-cube">3D</div>
                    <h3>Harta 3D do të shfaqet këtu</h3>
                    <p>Veturat, vendet e parkimit dhe rrugët interaktive.</p>
                </div>
            </div>
        </section>

        <footer>
            PARKSMART 3D <span>•</span> Smart Parking Simulation
        </footer>

    </main>
</div>

</body>
</html>
