<?php
if(PHP_SAPI!=='cli'){http_response_code(403);exit;}
require __DIR__.'/../config/database.php';
$name=trim(readline('Username: '));$pass=readline('Password (min 12 characters): ');
if(!$name||strlen($pass)<12)exit("Invalid credentials\n");
$s=$pdo->prepare('INSERT INTO ps_admins(username,password_hash) VALUES (?,?)');$s->execute([$name,password_hash($pass,PASSWORD_DEFAULT)]);echo "Created\n";
