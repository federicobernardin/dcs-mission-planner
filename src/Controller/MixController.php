<?php

declare(strict_types=1);

namespace App\Controller;

use App\Service\MixStorage;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Annotation\Route;

#[Route(path: '/api/mixes')]
final class MixController extends AbstractController
{
    public function __construct(private readonly MixStorage $mixStorage)
    {
    }

    #[Route(path: '', name: 'api_mixes_list', methods: ['GET'])]
    public function list(): JsonResponse
    {
        try {
            $mixes = $this->mixStorage->listMixes();
        } catch (\RuntimeException $exception) {
            return $this->json(
                ['error' => 'Impossibile recuperare le mix: ' . $exception->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        return $this->json(['mixes' => $mixes]);
    }

    #[Route(path: '', name: 'api_mixes_create', methods: ['POST'])]
    public function create(Request $request): JsonResponse
    {
        $rawContent = $request->getContent();
        if ($rawContent === '') {
            return $this->json(
                ['error' => 'Richiesta vuota'],
                Response::HTTP_BAD_REQUEST
            );
        }

        try {
            $payload = json_decode($rawContent, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $exception) {
            return $this->json(
                ['error' => 'Payload JSON non valido: ' . $exception->getMessage()],
                Response::HTTP_BAD_REQUEST
            );
        }

        if (!is_array($payload)) {
            return $this->json(
                ['error' => 'Payload JSON non riconosciuto'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $name = trim((string) ($payload['name'] ?? ''));
        if ($name === '') {
            return $this->json(
                ['error' => 'Il campo "name" è obbligatorio'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $groupIds = $this->normalizeGroupIds($payload['groupIds'] ?? $payload['group_ids'] ?? null);
        if ($groupIds === []) {
            return $this->json(
                ['error' => 'Seleziona almeno un gruppo per creare la mix'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $mission = $this->normalizeMissionMeta($payload['mission'] ?? null);
        $groups = $this->normalizeGroups($payload['groups'] ?? null, $groupIds);

        $storedPayload = [
            'mission' => $mission,
            'groups' => $groups,
        ];

        try {
            $created = $this->mixStorage->createMix(
                $name,
                $groupIds,
                $storedPayload,
                $mission['nome_missione'] ?? null,
                $mission['teatro'] ?? null,
                $mission['mission_date'] ?? null
            );
        } catch (\RuntimeException $exception) {
            return $this->json(
                ['error' => 'Impossibile salvare la mix: ' . $exception->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        if ($created === null) {
            return $this->json(
                ['error' => 'Impossibile salvare la mix. Riprova più tardi.'],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        return $this->json(
            ['mix' => $created],
            Response::HTTP_CREATED
        );
    }

    #[Route(path: '/{id}', name: 'api_mixes_update', methods: ['PUT'])]
    public function update(int $id, Request $request): JsonResponse
    {
        try {
            $existing = $this->mixStorage->getMix($id);
        } catch (\RuntimeException $exception) {
            return $this->json(
                ['error' => 'Impossibile recuperare la mix richiesta: ' . $exception->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        if ($existing === null) {
            return $this->json(
                ['error' => sprintf('Mix %d non trovata', $id)],
                Response::HTTP_NOT_FOUND
            );
        }

        $rawContent = $request->getContent();
        if ($rawContent === '') {
            return $this->json(
                ['error' => 'Richiesta vuota'],
                Response::HTTP_BAD_REQUEST
            );
        }

        try {
            $payload = json_decode($rawContent, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $exception) {
            return $this->json(
                ['error' => 'Payload JSON non valido: ' . $exception->getMessage()],
                Response::HTTP_BAD_REQUEST
            );
        }

        if (!is_array($payload)) {
            return $this->json(
                ['error' => 'Payload JSON non riconosciuto'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $name = trim((string) ($payload['name'] ?? ''));
        if ($name === '') {
            return $this->json(
                ['error' => 'Il campo "name" è obbligatorio'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $groupIds = $this->normalizeGroupIds($payload['groupIds'] ?? $payload['group_ids'] ?? null);
        if ($groupIds === []) {
            return $this->json(
                ['error' => 'Seleziona almeno un gruppo per aggiornare la mix'],
                Response::HTTP_BAD_REQUEST
            );
        }

        $mission = $this->normalizeMissionMeta($payload['mission'] ?? null);
        $groups = $this->normalizeGroups($payload['groups'] ?? null, $groupIds);

        $storedPayload = [
            'mission' => $mission,
            'groups' => $groups,
        ];

        try {
            $updated = $this->mixStorage->updateMix(
                $id,
                $name,
                $groupIds,
                $storedPayload,
                $mission['nome_missione'] ?? null,
                $mission['teatro'] ?? null,
                $mission['mission_date'] ?? null
            );
        } catch (\RuntimeException $exception) {
            return $this->json(
                ['error' => 'Impossibile aggiornare la mix: ' . $exception->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        if ($updated === null) {
            return $this->json(
                ['error' => sprintf('Mix %d non trovata', $id)],
                Response::HTTP_NOT_FOUND
            );
        }

        return $this->json(['mix' => $updated]);
    }

    #[Route(path: '/{id}', name: 'api_mixes_show', methods: ['GET'])]
    public function show(int $id): JsonResponse
    {
        try {
            $mix = $this->mixStorage->getMix($id);
        } catch (\RuntimeException $exception) {
            return $this->json(
                ['error' => 'Impossibile recuperare la mix richiesta: ' . $exception->getMessage()],
                Response::HTTP_INTERNAL_SERVER_ERROR
            );
        }

        if ($mix === null) {
            return $this->json(
                ['error' => sprintf('Mix %d non trovata', $id)],
                Response::HTTP_NOT_FOUND
            );
        }

        return $this->json(['mix' => $mix]);
    }

    /**
     * @param mixed $value
     *
     * @return array<int, string>
     */
    private function normalizeGroupIds(mixed $value): array
    {
        if (!is_array($value)) {
            return [];
        }

        $ids = [];
        foreach ($value as $item) {
            if (is_scalar($item)) {
                $id = trim((string) $item);
                if ($id !== '') {
                    $ids[] = $id;
                }
            }
        }

        $ids = array_values(array_unique($ids));
        sort($ids, SORT_STRING);

        return $ids;
    }

    /**
     * @param mixed $value
     *
     * @return array<string, string|null>
     */
    private function normalizeMissionMeta(mixed $value): array
    {
        if (!is_array($value)) {
            return [];
        }

        $missionName = $value['nome_missione'] ?? $value['mission_name'] ?? $value['name'] ?? null;
        $missionTheatre = $value['teatro'] ?? $value['mission_theatre'] ?? $value['theatre'] ?? null;
        $missionDate = $value['mission_date'] ?? $value['date'] ?? null;
        $roe = $value['roe'] ?? null;
        $threats = $value['threats'] ?? null;

        return array_filter(
            [
                'nome_missione' => $missionName !== null ? (string) $missionName : null,
                'teatro' => $missionTheatre !== null ? (string) $missionTheatre : null,
                'mission_date' => $missionDate !== null ? (string) $missionDate : null,
                'roe' => $this->normalizeOptionalString($roe),
                'threats' => $this->normalizeOptionalString($threats),
            ],
            static fn ($item) => $item !== null && $item !== ''
        );
    }

    /**
     * @param mixed $value
     * @param array<int, string> $allowedIds
     *
     * @return array<int, array<string, mixed>>
     */
    private function normalizeGroups(mixed $value, array $allowedIds): array
    {
        if (!is_array($value) || $value === []) {
            return [];
        }

        $allowed = array_flip($allowedIds);
        $result = [];

        foreach ($value as $group) {
            if (!is_array($group)) {
                continue;
            }

            $id = isset($group['id']) && is_scalar($group['id']) ? (string) $group['id'] : null;
            if ($id === null || !isset($allowed[$id])) {
                continue;
            }

            $normalized = array_filter(
                [
                    'id' => $id,
                    'name' => isset($group['name']) ? (string) $group['name'] : null,
                    'category' => isset($group['category']) ? (string) $group['category'] : null,
                    'country' => [
                        'name' => $group['countryName'] ?? $group['country_name'] ?? null,
                        'key' => $group['countryKey'] ?? $group['country_key'] ?? null,
                    ],
                    'task' => $group['task'] ?? $group['data']['task'] ?? null,
                    'shared_radios' => $group['sharedRadios'] ?? $group['radios'] ?? null,
                    'steerpoints' => $group['steerpoints'] ?? null,
                    'units' => $group['units'] ?? null,
                    'package' => $this->normalizePackageValue($group['package'] ?? null),
                    'radio_notes' => $this->normalizeRadioNotes($group['radio_notes'] ?? $group['radioNotes'] ?? null),
                    'airports' => $this->normalizeAirports($group['airports'] ?? $group['Airports'] ?? null),
                    'tot' => $this->normalizeTot($group['tot'] ?? null),
                ],
                static function ($item) {
                    if ($item === null) {
                        return false;
                    }
                    if (is_array($item) && $item === []) {
                        return false;
                    }

                    return true;
                }
            );

            $result[] = $normalized;
        }

        return $result;
    }

    private function normalizePackageValue(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        if (!is_scalar($value)) {
            return null;
        }

        $string = trim((string) $value);

        return $string !== '' ? $string : null;
    }

    /**
     * @return array<string, array<string, string>>|null
     */
    private function normalizeRadioNotes(mixed $value): ?array
    {
        if ($value === null) {
            return null;
        }

        if (!is_array($value)) {
            return null;
        }

        $result = [];

        foreach ($value as $radioKey => $channels) {
            if (!is_array($channels) || $channels === []) {
                continue;
            }

            $normalizedChannels = [];
            foreach ($channels as $channel => $note) {
                if (!is_scalar($note)) {
                    continue;
                }

                $noteString = trim((string) $note);
                if ($noteString === '') {
                    continue;
                }

                $normalizedChannels[(string) $channel] = $noteString;
            }

            if ($normalizedChannels !== []) {
                $result[(string) $radioKey] = $normalizedChannels;
            }
        }

        return $result !== [] ? $result : null;
    }

    private function normalizeAirports(mixed $value): ?array
    {
        if ($value === null) {
            return null;
        }

        if (!is_array($value)) {
            return null;
        }

        $departure = $this->normalizeAirportEntry($value['departure'] ?? null);
        $arrival = $this->normalizeAirportEntry($value['arrival'] ?? null);
        $alternate = $this->normalizeAirportEntry($value['alternate'] ?? null);
        $arrivalSame = filter_var(
            $value['arrival_same_as_departure'] ?? $value['arrivalSameAsDeparture'] ?? false,
            FILTER_VALIDATE_BOOLEAN
        );

        $result = [];

        if ($departure !== null) {
            $result['departure'] = $departure;
        }

        if ($arrival !== null) {
            $result['arrival'] = $arrival;
        }

        if ($alternate !== null) {
            $result['alternate'] = $alternate;
        }

        if ($arrivalSame) {
            $result['arrival_same_as_departure'] = true;
        }

        return $result !== [] ? $result : null;
    }

    private function normalizeTot(mixed $value): ?array
    {
        if ($value === null) {
            return null;
        }

        if (!is_array($value)) {
            return null;
        }

        $waypointId = $value['waypoint_id'] ?? $value['waypointId'] ?? null;
        if ($waypointId === null || $waypointId === '') {
            return null;
        }

        $waypointIdString = (string) $waypointId;
        if ($waypointIdString === '') {
            return null;
        }

        $missionTime = $value['mission_time'] ?? $value['missionTime'] ?? null;
        $missionTimeString = is_scalar($missionTime) ? trim((string) $missionTime) : null;
        if ($missionTimeString === '') {
            $missionTimeString = null;
        }

        $waypointName = $value['waypoint_name'] ?? $value['waypointName'] ?? null;
        $waypointNameString = is_scalar($waypointName) ? trim((string) $waypointName) : null;
        if ($waypointNameString === '') {
            $waypointNameString = null;
        }

        $result = ['waypoint_id' => $waypointIdString];

        if ($missionTimeString !== null) {
            $result['mission_time'] = $missionTimeString;
        }

        if ($waypointNameString !== null) {
            $result['waypoint_name'] = $waypointNameString;
        }

        return $result;
    }

    private function normalizeAirportEntry(mixed $value): ?array
    {
        if ($value === null) {
            return null;
        }

        if (is_scalar($value)) {
            $id = trim((string) $value);
            if ($id === '') {
                return null;
            }

            return ['id' => $id];
        }

        if (!is_array($value)) {
            return null;
        }

        $id = $value['id'] ?? $value['code'] ?? $value['dcs_code'] ?? null;
        if ($id === null || $id === '') {
            return null;
        }

        $result = ['id' => (string) $id];

        if (isset($value['name']) && $value['name'] !== '') {
            $result['name'] = (string) $value['name'];
        }

        if (isset($value['dcs_code']) && $value['dcs_code'] !== '') {
            $result['dcs_code'] = (string) $value['dcs_code'];
        } elseif (isset($value['code']) && $value['code'] !== '') {
            $result['dcs_code'] = (string) $value['code'];
        }

        if (isset($value['tacan']) && $value['tacan'] !== '') {
            $result['tacan'] = (string) $value['tacan'];
        }

        return $result;
    }

    private function normalizeOptionalString(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }

        if (!is_scalar($value)) {
            return null;
        }

        $trimmed = trim((string) $value);

        return $trimmed === '' ? null : $trimmed;
    }
}
