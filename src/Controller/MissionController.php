<?php

declare(strict_types=1);

namespace App\Controller;

use PhpOffice\PhpWord\TemplateProcessor;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\ResponseHeaderBag;
use Symfony\Component\Routing\Annotation\Route;

final class MissionController extends AbstractController
{
    #[Route(path: '/api/mission', name: 'api_mission_data', methods: ['GET'])]
    public function missionData(): JsonResponse
    {
        $projectDir = (string) $this->getParameter('kernel.project_dir');
        $missionPath = $projectDir . '/mission.json';

        if (!is_file($missionPath)) {
            return $this->json(
                ['error' => 'File mission.json non trovato'],
                Response::HTTP_NOT_FOUND
            );
        }

        $rawContent = file_get_contents($missionPath);
        if ($rawContent === false) {
            return $this->json(
                ['error' => 'Impossibile leggere mission.json'],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        $decoded = json_decode($rawContent, true);
        if (json_last_error() !== JSON_ERROR_NONE) {
            return $this->json(
                ['error' => 'mission.json non è un JSON valido: ' . json_last_error_msg()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        $processedMission = $this->buildProcessedMission($decoded);
        $decoded['processed_mission'] = $processedMission;
        $decoded['mission_date'] = $processedMission['mission_date'] ?? null;

        return $this->json($decoded);
    }

    #[Route(path: '/api/mission/group/{groupId}/export', name: 'api_mission_group_export', methods: ['GET'])]
    public function exportGroup(Request $request, string $groupId): Response
    {
        $projectDir = (string) $this->getParameter('kernel.project_dir');
        $missionPath = $projectDir . '/mission.json';

        if (!is_file($missionPath)) {
            return $this->json(
                ['error' => 'File mission.json non trovato'],
                Response::HTTP_NOT_FOUND
            );
        }

        $rawContent = file_get_contents($missionPath);
        if ($rawContent === false) {
            return $this->json(
                ['error' => 'Impossibile leggere mission.json'],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        $decoded = json_decode($rawContent, true);
        if (json_last_error() !== JSON_ERROR_NONE) {
            return $this->json(
                ['error' => 'mission.json non è un JSON valido: ' . json_last_error_msg()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        $processed = $this->buildProcessedMission($decoded);
        $group = null;

        foreach ($processed['groups'] as $item) {
            if (($item['id'] ?? null) === $groupId) {
                $group = $item;
                break;
            }
        }

        if ($group === null) {
            return $this->json(
                ['error' => sprintf('Gruppo %s non trovato', $groupId)],
                Response::HTTP_NOT_FOUND
            );
        }

        if (!class_exists(TemplateProcessor::class)) {
            return $this->json(
                ['error' => 'Libreria PHPWord non disponibile. Esegui "composer require phpoffice/phpword".'],
                Response::HTTP_FAILED_DEPENDENCY
            );
        }

        $templateRelative = (string) $request->query->get('template', 'templates/mission_template.docx');
        $templatePath = $projectDir . '/' . ltrim($templateRelative, '/');

        if (!is_file($templatePath)) {
            return $this->json(
                ['error' => sprintf('Template Word non trovato a: %s', $templateRelative)],
                Response::HTTP_NOT_FOUND
            );
        }

        try {
            $template = new TemplateProcessor($templatePath);
        } catch (\Throwable $e) {
            return $this->json(
                ['error' => 'Errore nel caricamento del template Word: ' . $e->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        $placeholders = $this->buildGroupTemplateValues($processed, $group);
        foreach ($placeholders as $key => $value) {
            $template->setValue($key, $value);
        }
        print_r($group['radios']);
        exit;
        foreach($group['steerpoints'] as $steerpoint){
            $stp_to_print[] = [
                'stp_number' => $steerpoint['index'] ?? '',
                'stp_name' => $steerpoint['name'] ?? '',
                'stp_time' => $steerpoint['mission_time'] ?? '',
                'stp_dist' => $steerpoint['distance_miles'] ?? '',
                'stp_speed' => isset($steerpoint['speed_kt']) ? (string) $steerpoint['speed_kt'] : '',
                'stp_speed_kt' => isset($steerpoint['speed_kt']) ? (string) $steerpoint['speed_kt'] : '',
                'stp_altitude' => isset($steerpoint['alt_ft']) ? (string) $steerpoint['alt_ft'] : ''
            ];
        }
        $template->cloneRowAndSetValues('stp_number', $stp_to_print ?? ['']);

        $tempFile = tempnam(sys_get_temp_dir(), 'docx');
        if ($tempFile === false) {
            return $this->json(
                ['error' => 'Impossibile creare il file temporaneo'],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        try {
            $template->saveAs($tempFile);
        } catch (\Throwable $e) {
            return $this->json(
                ['error' => 'Errore durante il salvataggio del documento Word: ' . $e->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        $missionName = $processed['nome_missione'] ?? 'mission';
        $groupName = $group['name'] ?? 'group';
        $filename = sprintf('%s_%s.docx', $this->slugify($missionName), $this->slugify($groupName));

        return (new BinaryFileResponse($tempFile))
            ->setContentDisposition(ResponseHeaderBag::DISPOSITION_ATTACHMENT, $filename ?: 'mission.docx')
            ->deleteFileAfterSend(true);
    }

    /**
     * Trasforma la missione nel formato già normalizzato per la UI o per l'esportazione.
     */
    private function buildProcessedMission(array $mission): array
    {
        $missionStartSeconds = isset($mission['orario_iniziale_secondi']) && is_numeric($mission['orario_iniziale_secondi'])
            ? (int) $mission['orario_iniziale_secondi']
            : null;

        $rawDate = $mission['original']['date'] ?? null;
        $dateComponents = $this->normalizeDateComponents($rawDate);
        $missionDateString = $this->formatMissionDate($dateComponents);

        return [
            'nome_missione' => $mission['nome_missione'] ?? null,
            'teatro' => $mission['teatro'] ?? null,
            'orario_iniziale_secondi' => $missionStartSeconds,
            'mission_date' => $missionDateString,
            'mission_date_components' => $dateComponents,
            'groups' => $this->extractGroups($mission, $missionStartSeconds),
        ];
    }

    /**
     * Estrae i gruppi da tutte le coalizioni e categorie previste.
     *
     * @param array $mission Mission decodificata
     * @param int|null $missionStartSeconds Orario di inizio missione
     *
     * @return array<int, array<string, mixed>>
     */
    private function extractGroups(array $mission, ?int $missionStartSeconds): array
    {
        if (!isset($mission['mission_data_completo']) || !is_array($mission['mission_data_completo'])) {
            return [];
        }

        $categories = ['plane', 'helicopter', 'vehicle', 'ship', 'static'];
        $groups = [];

        foreach ($mission['mission_data_completo'] as $countryKey => $countryData) {
            if (!is_array($countryData)) {
                continue;
            }

            $countryName = $countryData['name'] ?? sprintf('Country %s', $countryKey);

            foreach ($categories as $category) {
                if (!isset($countryData[$category]['group']) || !is_array($countryData[$category]['group'])) {
                    continue;
                }

                foreach ($countryData[$category]['group'] as $groupKey => $groupData) {
                    if (!is_array($groupData)) {
                        continue;
                    }

                    $groupId = implode('|', [$countryKey, $category, $groupKey]);

                    $steerpoints = $this->buildSteerpoints($groupData['route']['points'] ?? [], $missionStartSeconds);
                    $takeoffTime = $steerpoints !== [] ? ($steerpoints[0]['mission_time'] ?? null) : null;

                    $groups[] = [
                        'id' => $groupId,
                        'name' => $groupData['name'] ?? sprintf('%s %s', ucfirst($category), $groupKey),
                        'category' => $category,
                        'country' => [
                            'key' => $countryKey,
                            'name' => $countryName,
                        ],
                        'task' => $groupData['task'] ?? null,
                        'radios' => $this->extractSharedRadios($groupData['units'] ?? []),
                        'steerpoints' => $steerpoints,
                        'takeoff_time' => $takeoffTime,
                        'units' => $this->mapUnits($groupData['units'] ?? []),
                    ];
                }
            }
        }

        usort($groups, static function (array $a, array $b): int {
            return strcasecmp((string) $a['name'], (string) $b['name']);
        });

        return $groups;
    }

    /**
     * Rimuove il primo punto (parcheggio) e normalizza i waypoint rimanenti.
     *
     * @param array $pointsData Lista dei punti della rotta
     * @param int|null $missionStartSeconds Orario di inizio missione
     *
     * @return array<int, array<string, mixed>>
     */
    private function buildSteerpoints(array $pointsData, ?int $missionStartSeconds): array
    {
        if ($pointsData === []) {
            return [];
        }

        ksort($pointsData, SORT_NUMERIC);
        $points = array_values($pointsData);

        if (count($points) <= 1) {
            return [];
        }

        $normalized = [];
        $previous = $points[0];

        for ($i = 1, $count = count($points); $i < $count; $i++) {
            $current = $points[$i];
            if (!is_array($current)) {
                continue;
            }

            $distanceMeters = $this->distance2d($previous, $current);
            $distanceMiles = $distanceMeters !== null ? (int) round($distanceMeters * 0.000539957) : null;

            $etaSeconds = isset($current['ETA']) && is_numeric($current['ETA']) ? (int) round($current['ETA']) : null;
            $missionTime = null;
            if ($missionStartSeconds !== null && $etaSeconds !== null) {
                $missionTime = gmdate('H:i:s', $missionStartSeconds + $etaSeconds);
            }

            $normalized[] = [
                'index' => $i,
                'name' => $current['name'] ?? sprintf('Waypoint %d', $i),
                'type' => $current['type'] ?? null,
                'action' => $current['action'] ?? null,
                'alt_ft' => isset($current['alt']) && is_numeric($current['alt']) ? (int) round($current['alt'] * 3.28084) : null,
                'speed_kt' => isset($current['speed']) && is_numeric($current['speed']) ? (int) round($current['speed'] * 1.94384449) : null,
                'distance_miles' => $distanceMiles ?? ($i === 1 ? 0 : null),
                'coordinates' => [
                    'x' => $current['x'] ?? null,
                    'y' => $current['y'] ?? null,
                ],
                'eta_seconds' => $etaSeconds,
                'mission_time' => $missionTime,
            ];

            $previous = $current;
        }

        if ($normalized !== []) {
            $normalized[0]['distance_miles'] = 0;
        }

        return $normalized;
    }

    /**
     * Converte i canali radio della prima unità in blocchi COM1/COM2.
     *
     * @param array<int|string, mixed> $units
     *
     * @return array<string, array<int, array<string, mixed>>>|null
     */
    private function extractSharedRadios(array $units): ?array
    {
        if ($units === []) {
            return null;
        }

        $firstUnit = reset($units);
        if (!is_array($firstUnit)) {
            return null;
        }

        $radio = $firstUnit['Radio'] ?? $firstUnit['radio'] ?? null;
        if (!is_array($radio)) {
            return null;
        }

        $normalizeChannels = static function (?array $entry): ?array {
            if (!isset($entry['channels']) || !is_array($entry['channels'])) {
                return null;
            }

            $channels = [];
            foreach ($entry['channels'] as $channel => $frequency) {
                if (!is_numeric($frequency)) {
                    continue;
                }

                $channels[] = [
                    'channel' => (string) $channel,
                    'frequency' => (float) $frequency,
                ];
            }

            if ($channels === []) {
                return null;
            }

            usort($channels, static function (array $a, array $b): int {
                return strnatcasecmp($a['channel'], $b['channel']);
            });

            return $channels;
        };

        $com1 = $normalizeChannels($radio['1'] ?? null);
        $com2 = $normalizeChannels($radio['2'] ?? null);

        $result = [];

        if ($com1 !== null) {
            $result['com1'] = $com1;
        }

        if ($com2 !== null) {
            $result['com2'] = $com2;
        }

        return $result !== [] ? $result : null;
    }

    /**
     * Normalizza le unità del gruppo con i campi utili all'esportazione.
     *
     * @param array<int|string, mixed> $unitsData
     *
     * @return array<int, array<string, mixed>>
     */
    private function mapUnits(array $unitsData): array
    {
        if ($unitsData === []) {
            return [];
        }

        $units = [];

        foreach ($unitsData as $unitKey => $unit) {
            if (!is_array($unit)) {
                continue;
            }

            $units[] = [
                'key' => (string) $unitKey,
                'name' => isset($unit['name']) ? trim((string) $unit['name']) : null,
                'type' => $unit['type'] ?? null,
                'callsign' => $unit['callsign']['name'] ?? null,
                'parking' => $unit['parking'] ?? $unit['parking_id'] ?? null,
                'onboard_num' => $unit['onboard_num'] ?? null,
                'position' => [
                    'x' => $unit['x'] ?? null,
                    'y' => $unit['y'] ?? null,
                    'alt_ft' => isset($unit['alt']) && is_numeric($unit['alt']) ? (int) round($unit['alt'] * 3.28084) : null,
                ],
            ];
        }

        usort($units, static function (array $a, array $b): int {
            return strcasecmp((string) ($a['name'] ?? ''), (string) ($b['name'] ?? ''));
        });

        return $units;
    }

    /**
     * Calcola la distanza 2D tra due punti sfruttando x/y.
     *
     * @param array<string, mixed> $p1
     * @param array<string, mixed> $p2
     */
    private function distance2d(array $p1, array $p2): ?float
    {
        if (!isset($p1['x'], $p1['y'], $p2['x'], $p2['y'])) {
            return null;
        }

        if (!is_numeric($p1['x']) || !is_numeric($p1['y']) || !is_numeric($p2['x']) || !is_numeric($p2['y'])) {
            return null;
        }

        $dx = (float) $p1['x'] - (float) $p2['x'];
        $dy = (float) $p1['y'] - (float) $p2['y'];

        return sqrt(($dx * $dx) + ($dy * $dy));
    }

    private function buildGroupTemplateValues(array $mission, array $group): array
    {
        $radios = $group['radios'] ?? [];
        $radioNotes = $group['radio_notes'] ?? $group['radioNotes'] ?? [];
        $airports = $group['airports'] ?? null;
        $tot = $group['tot'] ?? null;

        $totMissionTime = '';
        $totWaypointName = '';

        if (is_array($tot)) {
            $totMissionTime = (string) ($tot['mission_time'] ?? '');
            $totWaypointName = (string) ($tot['waypoint_name'] ?? '');

            if ($totMissionTime === '' && isset($tot['waypoint_id'], $group['steerpoints'])) {
                $steerpoint = $this->findSteerpointById($group['steerpoints'], (string) $tot['waypoint_id']);
                if ($steerpoint !== null) {
                    $totMissionTime = (string) ($steerpoint['mission_time'] ?? '');
                    $totWaypointName = (string) ($steerpoint['name'] ?? $totWaypointName);
                }
            }
        }

        $package = (string) ($group['package'] ?? $group['metadata']['package'] ?? '');

        $departureAirport = is_array($airports) ? ($airports['departure'] ?? null) : null;
        $arrivalAirport = is_array($airports) ? ($airports['arrival'] ?? null) : null;
        $alternateAirport = is_array($airports) ? ($airports['alternate'] ?? null) : null;

        return [
            'mission_name' => (string) ($mission['nome_missione'] ?? ''),
            'mission_theatre' => (string) ($mission['teatro'] ?? ''),
            'mission_start_time' => isset($mission['orario_iniziale_secondi'])
                ? gmdate('H:i:s', (int) $mission['orario_iniziale_secondi'])
                : '',
            'mission_date' => (string) ($mission['mission_date'] ?? ''),
            'group_name' => (string) ($group['name'] ?? ''),
            'group_category' => isset($group['category']) ? strtoupper((string) $group['category']) : '',
            'group_country' => (string) ($group['country']['name'] ?? ''),
            'group_task' => (string) ($group['task'] ?? ''),
            'group_takeoff_time' => (string) ($group['takeoff_time'] ?? ''),
            'group_package' => $package,
            'group_tot_time' => $totMissionTime,
            'group_tot_waypoint' => $totWaypointName,
            'airport_departure' => $this->formatAirportEntry($departureAirport),
            'airport_arrival' => $this->formatAirportEntry($arrivalAirport),
            'airport_alternate' => $this->formatAirportEntry($alternateAirport),
            'airport_departure_name' => $this->extractAirportField($departureAirport, ['name']),
            'airport_departure_code' => $this->extractAirportField($departureAirport, ['dcs_code', 'code']),
            'airport_departure_tacan' => $this->extractAirportField($departureAirport, ['tacan']),
            'airport_departure_runways' => $this->formatRunwaysList($departureAirport['runways'] ?? null),
            'airport_departure_frequencies' => $this->formatFrequenciesList($departureAirport['frequencies'] ?? null),
            'airport_arrival_name' => $this->extractAirportField($arrivalAirport, ['name']),
            'airport_arrival_code' => $this->extractAirportField($arrivalAirport, ['dcs_code', 'code']),
            'airport_arrival_tacan' => $this->extractAirportField($arrivalAirport, ['tacan']),
            'airport_arrival_runways' => $this->formatRunwaysList($arrivalAirport['runways'] ?? null),
            'airport_arrival_frequencies' => $this->formatFrequenciesList($arrivalAirport['frequencies'] ?? null),
            'airport_alternate_name' => $this->extractAirportField($alternateAirport, ['name']),
            'airport_alternate_code' => $this->extractAirportField($alternateAirport, ['dcs_code', 'code']),
            'airport_alternate_tacan' => $this->extractAirportField($alternateAirport, ['tacan']),
            'airport_alternate_runways' => $this->formatRunwaysList($alternateAirport['runways'] ?? null),
            'airport_alternate_frequencies' => $this->formatFrequenciesList($alternateAirport['frequencies'] ?? null),
            'radios_com1' => $this->formatRadioBlock($radios['com1'] ?? null, $radioNotes['com1'] ?? null),
            'radios_com2' => $this->formatRadioBlock($radios['com2'] ?? null, $radioNotes['com2'] ?? null),
            'steerpoints' => $this->formatSteerpointsBlock($group['steerpoints'] ?? []),
            'units' => $this->formatUnitsBlock($group['units'] ?? []),
        ];
    }

    /**
     * @param array<int, array<string, mixed>>|null $channels
     */
    private function formatRadioBlock(?array $channels, ?array $notes = null): string
    {
        if ($channels === null || $channels === []) {
            return '—';
        }

        $lines = [];
        foreach ($channels as $channel) {
            $ch = $channel['channel'] ?? '?';
            $freq = isset($channel['frequency'])
                ? $this->formatFrequencyValue((float) $channel['frequency']) . ' MHz'
                : '—';

            $note = null;
            if ($notes && is_array($notes)) {
                $channelKey = (string) ($channel['channel'] ?? '');
                $note = $notes[$channelKey] ?? $notes[(string) $ch] ?? null;
            }

            $lines[] = sprintf(
                'CH %s • %s%s',
                $ch,
                $freq,
                $note !== null && $note !== '' ? ' • ' . (string) $note : ''
            );
        }

        return $this->formatMultiline($lines);
    }

    /**
     * @param array<int, array<string, mixed>> $steerpoints
     */
    private function formatSteerpointsBlock(array $steerpoints): string
    {
        if ($steerpoints === []) {
            return '—';
        }

        $lines = [];
        foreach ($steerpoints as $index => $steerpoint) {
            $wpIndex = $index + 1;
            $name = $steerpoint['name'] ?? sprintf('Waypoint %d', $wpIndex);
            $alt = $this->formatValueWithUnit($steerpoint['alt_ft'] ?? null, 'ft');
            $speed = $this->formatValueWithUnit($steerpoint['speed_kt'] ?? null, 'kt');
            $distance = $this->formatValueWithUnit($steerpoint['distance_miles'] ?? null, 'mi');
            $time = $steerpoint['mission_time'] ?? '—';

            $lines[] = sprintf('%d) %s | ALT %s | SPD %s | DIST %s | TIME %s', $wpIndex, $name, $alt, $speed, $distance, $time);
        }

        return $this->formatMultiline($lines);
    }

    /**
     * @param array<int, array<string, mixed>> $units
     */
    private function formatUnitsBlock(array $units): string
    {
        if ($units === []) {
            return '—';
        }

        $lines = [];
        foreach ($units as $unit) {
            $name = $unit['name'] ?? ($unit['key'] ?? 'Unità');
            $type = $unit['type'] ?? '—';
            $callsign = $unit['callsign'] ?? '—';
            $parking = $unit['parking'] ?? '—';

            $lines[] = sprintf('%s | Tipo: %s | Callsign: %s | Parking: %s', $name, $type, $callsign, $parking);
        }

        return $this->formatMultiline($lines);
    }

    private function formatAirportEntry(?array $airport): string
    {
        if ($airport === null) {
            return '—';
        }

        $name = $airport['name'] ?? '';
        $code = $airport['dcs_code'] ?? $airport['code'] ?? '';
        $tacan = $airport['tacan'] ?? '';

        $parts = [];
        if ($name !== '') {
            $parts[] = (string) $name;
        }
        if ($code !== '') {
            $parts[] = sprintf('DCS: %s', $code);
        }
        if ($tacan !== '') {
            $parts[] = sprintf('TACAN: %s', $tacan);
        }

        return $parts !== [] ? implode(' • ', $parts) : '—';
    }

    /**
     * @param array<string, mixed>|null $airport
     * @param array<int, string> $keys
     */
    private function extractAirportField(?array $airport, array $keys): string
    {
        if ($airport === null) {
            return '';
        }

        foreach ($keys as $key) {
            if (!array_key_exists($key, $airport)) {
                continue;
            }

            $value = $airport[$key];
            if ($value === null) {
                continue;
            }

            $stringValue = trim((string) $value);
            if ($stringValue !== '') {
                return $stringValue;
            }
        }

        return '';
    }

    /**
     * @param mixed $runways
     */
    private function formatRunwaysList(mixed $runways): string
    {
        if (!is_array($runways) || $runways === []) {
            return '';
        }

        $lines = [];
        foreach ($runways as $runway) {
            if (!is_array($runway)) {
                continue;
            }

            $number = isset($runway['number']) ? trim((string) $runway['number']) : '';
            $length = $runway['length'] ?? null;

            $lengthLabel = '';
            if (is_numeric($length)) {
                $lengthLabel = sprintf('%s m', number_format((float) $length, 0, '.', ''));
            } elseif (is_string($length) && trim($length) !== '') {
                $lengthLabel = trim($length);
            }

            $parts = [];
            if ($number !== '') {
                $parts[] = sprintf('RWY %s', $number);
            }
            if ($lengthLabel !== '') {
                $parts[] = $lengthLabel;
            }

            if ($parts !== []) {
                $lines[] = implode(' • ', $parts);
            }
        }

        return $lines !== [] ? implode(PHP_EOL, $lines) : '';
    }

    /**
     * @param mixed $frequencies
     */
    private function formatFrequenciesList(mixed $frequencies): string
    {
        if (!is_array($frequencies) || $frequencies === []) {
            return '';
        }

        $lines = [];
        foreach ($frequencies as $frequency) {
            if ($frequency === null || $frequency === '') {
                continue;
            }

            if (is_numeric($frequency)) {
                $lines[] = $this->formatFrequencyValue((float) $frequency) . ' MHz';
                continue;
            }

            if (is_string($frequency)) {
                $label = trim($frequency);
                if ($label === '') {
                    continue;
                }

                if (!preg_match('/\bMHz$/i', $label)) {
                    $label .= ' MHz';
                }

                $lines[] = $label;
            }
        }

        return $lines !== [] ? implode(PHP_EOL, $lines) : '';
    }

    /**
     * @param array<int, array<string, mixed>> $steerpoints
     */
    private function findSteerpointById(array $steerpoints, string $identifier): ?array
    {
        foreach ($steerpoints as $steerpoint) {
            if (!is_array($steerpoint)) {
                continue;
            }

            $candidateId = null;
            if (isset($steerpoint['id'])) {
                $candidateId = (string) $steerpoint['id'];
            } elseif (isset($steerpoint['index'])) {
                $candidateId = (string) $steerpoint['index'];
            }

            if ($candidateId !== null && $candidateId === $identifier) {
                return $steerpoint;
            }
        }

        return null;
    }

    /**
     * @param array<int, string> $lines
     */
    private function formatMultiline(array $lines): string
    {
        $filtered = array_values(array_filter($lines, static fn (string $line): bool => trim($line) !== ''));

        return $filtered !== [] ? implode(PHP_EOL, $filtered) : '—';
    }

    private function formatValueWithUnit(mixed $value, string $unit): string
    {
        if ($value === null || $value === '' || !is_numeric($value)) {
            return '—';
        }

        return sprintf('%d %s', (int) $value, $unit);
    }

    private function slugify(string $text): string
    {
        $transliterated = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $text);
        $text = $transliterated !== false ? $transliterated : $text;
        $text = preg_replace('/[^a-zA-Z0-9]+/', '-', (string) $text) ?? '';
        $text = trim($text, '-');

        return $text !== '' ? strtolower($text) : 'document';
    }

    private function formatFrequencyValue(float $frequency): string
    {
        $value = number_format($frequency, 2, '.', '');
        return rtrim(rtrim($value, '0'), '.');
    }

    /**
     * @param array<string, mixed>|null $raw
     */
    private function normalizeDateComponents(mixed $raw): ?array
    {
        if (!is_array($raw)) {
            return null;
        }

        if (!isset($raw['Year'], $raw['Month'], $raw['Day'])) {
            return null;
        }

        if (!is_numeric($raw['Year']) || !is_numeric($raw['Month']) || !is_numeric($raw['Day'])) {
            return null;
        }

        return [
            'year' => (int) $raw['Year'],
            'month' => (int) $raw['Month'],
            'day' => (int) $raw['Day'],
        ];
    }

    /**
     * @param array<string, int>|null $components
     */
    private function formatMissionDate(?array $components): ?string
    {
        if ($components === null) {
            return null;
        }

        $dateString = sprintf(
            '%04d-%02d-%02d',
            $components['year'],
            $components['month'],
            $components['day']
        );

        $date = \DateTimeImmutable::createFromFormat('Y-m-d', $dateString);
        if ($date === false) {
            return null;
        }

        return $date->format('d/m/Y');
    }
}
