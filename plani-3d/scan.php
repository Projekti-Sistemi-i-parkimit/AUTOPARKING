
<?php
// ParkSmart 3D - Skanimi QR dhe menaxhimi i sesionit
?>
<!DOCTYPE html>
<html lang="sq">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ParkSmart 3D - QR Scan</title>

    <script src="https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js"></script>

    <style>
        * { box-sizing: border-box; }

        body {
            margin: 0;
            min-height: 100vh;
            font-family: Arial, sans-serif;
            color: #eaf3ff;
            background: #081321;
            padding: 30px 16px;
        }

        .container {
            max-width: 850px;
            margin: auto;
        }

        .top {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 25px;
            gap: 15px;
        }

        .logo {
            font-size: 25px;
            font-weight: bold;
            color: #31c9ff;
        }

        .back {
            color: #31c9ff;
            text-decoration: none;
            border: 1px solid #23445f;
            padding: 10px 15px;
            border-radius: 9px;
        }

        .card {
            background: #101f31;
            border: 1px solid #20364d;
            border-radius: 18px;
            padding: 25px;
            margin-bottom: 20px;
            box-shadow: 0 12px 35px #0003;
        }

        h1 { margin-top: 0; font-size: 26px; }
        h2 { font-size: 19px; }

        .muted { color: #91a6bc; line-height: 1.6; }

        #reader {
            width: 100%;
            max-width: 430px;
            margin: 20px auto;
            overflow: hidden;
            border-radius: 12px;
        }

        input {
            width: 100%;
            padding: 14px;
            background: #081321;
            color: white;
            border: 1px solid #34516c;
            border-radius: 9px;
            font-size: 15px;
            margin: 10px 0;
            outline: none;
        }

        button {
            border: 0;
            padding: 13px 18px;
            border-radius: 9px;
            font-size: 14px;
            font-weight: bold;
            cursor: pointer;
            margin: 5px 4px 5px 0;
        }

        .primary { background: #16a9e0; color: white; }
        .success { background: #13a875; color: white; }
        .danger { background: #e34f60; color: white; }
        button:disabled { opacity: .5; cursor: not-allowed; }

        .center { text-align: center; }

        .status {
            padding: 13px;
            border-radius: 9px;
            background: #172b40;
            color: #b9d2e9;
            margin-top: 15px;
            line-height: 1.5;
        }

        .details {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 12px;
            margin-top: 20px;
        }

        .detail {
            background: #0a1929;
            padding: 15px;
            border-radius: 10px;
        }

        .detail small {
            display: block;
            color: #91a6bc;
            margin-bottom: 8px;
        }

        .detail strong { font-size: 18px; }

        .timer {
            font-size: 38px;
            color: #35d7ff;
            font-weight: bold;
            margin: 15px 0;
            font-variant-numeric: tabular-nums;
        }

        .amount {
            font-size: 32px;
            font-weight: bold;
            color: #27d99a;
            margin: 15px 0;
        }

        .hidden { display: none; }

        @media(max-width: 550px) {
            .details { grid-template-columns: 1fr; }
            .top { align-items: flex-start; }
            h1 { font-size: 22px; }
        }
    </style>
</head>

<body>

<div class="container">

    <div class="top">
        <div class="logo">PARKSMART 3D</div>
        <a href="index.php" class="back">← Dashboard</a>
    </div>

    <div class="card center" id="scanSection">
        <h1>Skano QR kodin</h1>
        <p class="muted">
            Skano QR kodin e parkingut për të filluar sesionin.
            Mund ta vendosësh edhe kodin manualisht.
        </p>

        <div id="reader"></div>

        <button class="primary" id="startCamera">
            <span>📷</span> Aktivizo kamerën
        </button>

        <button class="danger" id="stopCamera" disabled>
            Ndale kamerën
        </button>

        <div class="status" id="scanStatus">
            Kamera nuk është aktivizuar.
        </div>

        <h2 style="margin-top:25px;">Ose vendose kodin QR manualisht</h2>

        <input
            type="text"
            id="qrToken"
            placeholder="Shkruaj kodin QR këtu..."
        >

        <button class="success" id="manualStart">
            Fillo sesionin
        </button>
    </div>

    <div class="card hidden" id="sessionSection">
        <h1>Sesioni është aktiv</h1>
        <p class="muted">Të dhënat e parkingut dhe koha e qëndrimit.</p>

        <div class="details">
            <div class="detail">
                <small>Parking</small>
                <strong id="parkingName">-</strong>
            </div>

            <div class="detail">
                <small>Vendi</small>
                <strong id="spaceCode">-</strong>
            </div>

            <div class="detail">
                <small>Kati</small>
                <strong id="floorName">-</strong>
            </div>

            <div class="detail">
                <small>Pagesa për orë</small>
                <strong id="hourlyRate">-</strong>
            </div>
        </div>

        <div class="center" style="margin-top:30px;">
            <p class="muted">Koha e kaluar në parking</p>
            <div class="timer" id="timer">00:00:00</div>

            <p class="muted">Pagesa e përafërt</p>
            <div class="amount" id="liveAmount">0.00 €</div>

            <button class="danger" id="endSession">
                Përfundo sesionin
            </button>
        </div>
    </div>

    <div class="card hidden center" id="paymentSection">
        <h1>Sesioni përfundoi!</h1>
        <p class="muted">Përmbledhja e pagesës për parkingun.</p>

        <div class="details">
            <div class="detail">
                <small>Vendi</small>
                <strong id="finalSpace">-</strong>
            </div>

            <div class="detail">
                <small>Kohëzgjatja</small>
                <strong id="finalDuration">-</strong>
            </div>
        </div>

        <p class="muted" style="margin-top:25px;">Shuma për pagesë</p>
        <div class="amount" id="finalAmount">0.00 €</div>

        <div class="status">
            Pagesa është regjistruar në sistem si në pritje.
            Konfirmimi i pagesës do të bëhet veçmas.
        </div>

        <button class="primary" onclick="location.reload()">
            Skanim i ri
        </button>
        <a href="index.php" class="back">Dashboard</a>
    </div>

</div>

<script>
let scanner = null;
let cameraRunning = false;
let activeSessionId = null;
let sessionStartedAt = null;
let hourlyRate = 0;
let timerInterval = null;
let requestInProgress = false;

const scanStatus = document.getElementById('scanStatus');

function showStatus(message) {
    scanStatus.textContent = message;
}

function extractToken(value) {
    value = String(value || '').trim();

    // Nëse QR kodi përmban URL, nxirre token-in prej saj.
    try {
        const url = new URL(value);
        const token = url.searchParams.get('token')
            || url.searchParams.get('qr_token');

        if (token) return token;
    } catch (e) {
        // Kodi mund të jetë token i thjeshtë.
    }

    return value;
}

async function stopCamera() {
    if (scanner && cameraRunning) {
        try {
            await scanner.stop();
            scanner.clear();
        } catch (e) {
            console.warn(e);
        }
    }

    cameraRunning = false;
    document.getElementById('startCamera').disabled = false;
    document.getElementById('stopCamera').disabled = true;
}

document.getElementById('startCamera').addEventListener('click', async () => {
    if (cameraRunning) return;

    try {
        scanner = new Html5Qrcode('reader');

        await scanner.start(
            { facingMode: 'environment' },
            {
                fps: 10,
                qrbox: { width: 240, height: 240 }
            },
            async (decodedText) => {
                if (requestInProgress) return;

                document.getElementById('qrToken').value =
                    extractToken(decodedText);

                await stopCamera();
                await startParkingSession(extractToken(decodedText));
            },
            () => {}
        );

        cameraRunning = true;
        document.getElementById('startCamera').disabled = true;
        document.getElementById('stopCamera').disabled = false;
        showStatus('Kamera u aktivizua. Drejtoje te QR kodi.');

    } catch (error) {
        showStatus(
            'Kamera nuk mund të aktivizohet. Lejo qasjen në kamerë dhe provo përsëri.'
        );
        console.error(error);
    }
});

document.getElementById('stopCamera').addEventListener('click', stopCamera);

document.getElementById('manualStart').addEventListener('click', async () => {
    const token = extractToken(document.getElementById('qrToken').value);

    if (!token) {
        showStatus('Shkruaje kodin QR së pari.');
        return;
    }

    await startParkingSession(token);
});

async function startParkingSession(token) {
    if (!token || requestInProgress) return;

    requestInProgress = true;
    showStatus('Duke kontrolluar QR kodin...');

    try {
        const response = await fetch('api/start-session.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ qr_token: token })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || 'Nuk mund të fillohet sesioni.');
        }

        activeSessionId = data.session_id;
        hourlyRate = Number(data.rate || 0);
        sessionStartedAt = data.started_at
            ? new Date(data.started_at.replace(' ', 'T'))
            : new Date();

        if (isNaN(sessionStartedAt.getTime())) {
            sessionStartedAt = new Date();
        }

        document.getElementById('parkingName').textContent =
            data.parking || '-';

        document.getElementById('spaceCode').textContent =
            data.space_code || '-';

        document.getElementById('floorName').textContent =
            data.floor || '-';

        document.getElementById('hourlyRate').textContent =
            hourlyRate.toFixed(2) + ' € / orë';

        document.getElementById('scanSection').classList.add('hidden');
        document.getElementById('sessionSection').classList.remove('hidden');

        updateTimer();
        timerInterval = setInterval(updateTimer, 1000);

    } catch (error) {
        showStatus(error.message);
    } finally {
        requestInProgress = false;
    }
}

function updateTimer() {
    if (!sessionStartedAt) return;

    const seconds = Math.max(
        0,
        Math.floor((Date.now() - sessionStartedAt.getTime()) / 1000)
    );

    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;

    document.getElementById('timer').textContent =
        String(hours).padStart(2, '0') + ':' +
        String(minutes).padStart(2, '0') + ':' +
        String(remainingSeconds).padStart(2, '0');

    const estimatedAmount = (seconds / 3600) * hourlyRate;

    document.getElementById('liveAmount').textContent =
        estimatedAmount.toFixed(2) + ' €';
}

document.getElementById('endSession').addEventListener('click', async () => {
    if (!activeSessionId || requestInProgress) return;

    if (!confirm('A dëshiron ta përfundosh sesionin?')) return;

    requestInProgress = true;

    const button = document.getElementById('endSession');
    button.disabled = true;
    button.textContent = 'Duke përfunduar...';

    try {
        const response = await fetch('api/end-session.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: activeSessionId })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || 'Sesioni nuk mund të përfundohet.');
        }

        clearInterval(timerInterval);

        document.getElementById('finalSpace').textContent =
            document.getElementById('spaceCode').textContent;

        document.getElementById('finalDuration').textContent =
            data.duration || (
                data.duration_minutes !== undefined
                    ? data.duration_minutes + ' minuta'
                    : document.getElementById('timer').textContent
            );

        const finalAmount = Number(
            data.amount ?? data.total_amount ?? data.total ?? 0
        );

        document.getElementById('finalAmount').textContent =
            finalAmount.toFixed(2) + ' €';

        document.getElementById('sessionSection').classList.add('hidden');
        document.getElementById('paymentSection').classList.remove('hidden');

    } catch (error) {
        alert(error.message);
        button.disabled = false;
        button.textContent = 'Përfundo sesionin';
    } finally {
        requestInProgress = false;
    }
});

// Lejo skanimin nëse faqja hapet me ?token=...
const urlParams = new URLSearchParams(window.location.search);
const initialToken = urlParams.get('token') || urlParams.get('qr_token');

if (initialToken) {
    document.getElementById('qrToken').value = initialToken;
}
</script>

</body>
</html>
