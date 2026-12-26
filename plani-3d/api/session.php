<?php
require_once __DIR__.'/../config/database.php';
header('Content-Type: application/json'); header('Cache-Control: no-store');
function fail($message,$code=400){http_response_code($code);echo json_encode(['success'=>false,'message'=>$message]);exit;}
function query($sql,$args=[]){global $pdo;$s=$pdo->prepare($sql);$s->execute($args);return $s;}
$d=json_decode(file_get_contents('php://input'),true) ?: []; $action=$d['action']??'status';
if($_SERVER['REQUEST_METHOD']!=='POST') fail('POST required',405);
try{
$pdo->beginTransaction();
if($action==='reserve'){
if(query("SELECT value FROM ps_settings WHERE name='emergency'")->fetchColumn()==='1'){$pdo->rollBack();fail('Rezervimet janë ndalur për emergjencë.',409);}
$id=filter_var($d['space_id']??null,FILTER_VALIDATE_INT);
$s=query('SELECT ps.*,pf.lot_id,pl.hourly_rate FROM parking_spaces ps JOIN parking_floors pf ON pf.id=ps.floor_id JOIN parking_lots pl ON pl.id=pf.lot_id WHERE ps.id=? AND pl.is_active=1 FOR UPDATE',[$id])->fetch();
$physical=query('SELECT id FROM parking_lots WHERE is_active=1 ORDER BY id LIMIT 1')->fetchColumn();
if(!$s || $s['status']!=='free' || $s['lot_id']==$physical){$pdo->rollBack();fail('Vendi nuk është i disponueshëm për rezervim demonstrues.',409);}
$token=bin2hex(random_bytes(32));$code='PS-'.bin2hex(random_bytes(12));
query("INSERT INTO reservations(space_id,customer_name,reservation_code,status,reserved_at,expires_at) VALUES (?, '', ?, 'confirmed', NOW(),NULL)",[$id,$code]);$rid=$pdo->lastInsertId();
query("INSERT INTO parking_sessions(space_id,reservation_id,started_at,hourly_rate,status) VALUES (?,?,NOW(),?,'active')",[$id,$rid,$s['hourly_rate']]);$sid=$pdo->lastInsertId();
query('INSERT INTO ps_session_tokens(session_id,token_hash) VALUES (?,?)',[$sid,hash('sha256',$token)]);
query("UPDATE parking_spaces SET status='occupied' WHERE id=?",[$id]);
}else{
$token=$d['token']??'';if(!is_string($token)||!preg_match('/^[a-f0-9]{64}$/D',$token)){$pdo->rollBack();fail('Biletë e pavlefshme',403);}
$sid=query('SELECT session_id FROM ps_session_tokens WHERE token_hash=?',[hash('sha256',$token)])->fetchColumn();if(!$sid){$pdo->rollBack();fail('Biletë e pavlefshme',403);}
$s=query('SELECT * FROM parking_sessions WHERE id=? FOR UPDATE',[$sid])->fetch();
if($action==='end' && $s['status']==='active'){
$seconds=(int)query('SELECT GREATEST(0,TIMESTAMPDIFF(SECOND,started_at,NOW())) FROM parking_sessions WHERE id=?',[$sid])->fetchColumn();$minutes=(int)ceil($seconds/60);$amount=round($seconds*(float)$s['hourly_rate']/3600,2);
query("UPDATE parking_sessions SET ended_at=NOW(),duration_minutes=?,total_amount=?,status='completed' WHERE id=?",[$minutes,$amount,$sid]);
query("INSERT INTO payments(session_id,amount,payment_method,payment_status) VALUES (?,?,'cash','pending')",[$sid,$amount]);
query("UPDATE parking_spaces SET status='free' WHERE id=? AND floor_id IN (SELECT id FROM parking_floors WHERE lot_id <> (SELECT MIN(id) FROM parking_lots WHERE is_active=1))",[$s['space_id']]);
}elseif(!in_array($action,['status','end'],true)){$pdo->rollBack();fail('Veprim i panjohur');}
}
$r=query('SELECT s.id,s.status,s.hourly_rate,s.total_amount,s.started_at,s.ended_at, GREATEST(0,TIMESTAMPDIFF(SECOND,s.started_at,COALESCE(s.ended_at,NOW()))) elapsed,ps.space_code,pf.id floor_id,pf.floor_name,pl.id lot_id,pl.name parking_name FROM parking_sessions s JOIN parking_spaces ps ON ps.id=s.space_id JOIN parking_floors pf ON pf.id=ps.floor_id JOIN parking_lots pl ON pl.id=pf.lot_id WHERE s.id=?',[$sid])->fetch();
$pdo->commit();echo json_encode(['success'=>true,'token'=>$token,'ticket'=>$r]);
}catch(Throwable $e){if($pdo->inTransaction())$pdo->rollBack();error_log($e->getMessage());fail('Gabim në databazë. Kontrollo migrimin SQL.',500);}
