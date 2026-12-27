<?php
$pdo->exec("UPDATE parking_spaces s JOIN parking_floors f ON f.id=s.floor_id LEFT JOIN ps_sensor_state t ON t.space_id=s.id SET s.status='unknown' WHERE f.lot_id=1 AND (t.last_seen IS NULL OR t.last_seen < NOW()-INTERVAL 60 SECOND)");
