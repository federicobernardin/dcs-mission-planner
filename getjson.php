<?php
$mission = json_decode(file_get_contents('mission.json'), true);

foreach($mission['mission_data_completo'][1]['plane']['group'] as $group) {
    $groups[$group['name']] = $group;
}

/* print_r(array_keys($groups));

print_r($groups['JEDI']['units'][1]); */

$p1 = [118870.35428602,-160678.82401052];

$p2 = [-42717.78861667,128670.41396013];

$dx = $p2[0] - $p1[0];
$dy = $p2[1] - $p1[1];
$distance = sqrt($dx * $dx + $dy * $dy);
echo "Distance: $distance m";
$distance = $distance*0.000539957;
echo "Distance: $distance Mi";
