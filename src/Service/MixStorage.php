<?php

declare(strict_types=1);

namespace App\Service;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception as DoctrineException;
use Doctrine\DBAL\Types\Types;
use RuntimeException;

/**
 * Lightweight persistence layer for mission mixes.
 */
final class MixStorage
{
    public function __construct(private readonly Connection $connection)
    {
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function listMixes(): array
    {
        try {
            $rows = $this->connection->fetchAllAssociative(
                'SELECT id, name, mission_name, mission_theatre, mission_date, group_ids, created_at
                 FROM mixes
                 ORDER BY created_at DESC, id DESC'
            );
        } catch (DoctrineException $exception) {
            throw new RuntimeException('Impossibile leggere le mix salvate: ' . $exception->getMessage(), 0, $exception);
        }

        return array_map(
            fn (array $row) => $this->hydrateRow($row, includePayload: false),
            $rows
        );
    }

    public function getMix(int $id): ?array
    {
        try {
            $row = $this->connection->fetchAssociative(
                'SELECT id, name, mission_name, mission_theatre, mission_date, group_ids, payload_json, created_at
                 FROM mixes
                 WHERE id = :id',
                ['id' => $id],
                ['id' => Types::INTEGER]
            );
        } catch (DoctrineException $exception) {
            throw new RuntimeException('Impossibile leggere la mix richiesta: ' . $exception->getMessage(), 0, $exception);
        }

        if ($row === false || $row === null) {
            return null;
        }

        return $this->hydrateRow($row, includePayload: true);
    }

    /**
     * @param array<int, string> $groupIds
     * @param array<string, mixed> $payload
     */
    public function createMix(
        string $name,
        array $groupIds,
        array $payload,
        ?string $missionName,
        ?string $missionTheatre,
        ?string $missionDate
    ): ?array {
        try {
            $this->connection->insert(
                'mixes',
                [
                    'name' => $name,
                    'mission_name' => $missionName,
                    'mission_theatre' => $missionTheatre,
                    'mission_date' => $missionDate,
                    'group_ids' => $groupIds,
                    'payload_json' => $payload,
                ],
                [
                    'name' => Types::STRING,
                    'mission_name' => Types::STRING,
                    'mission_theatre' => Types::STRING,
                    'mission_date' => Types::STRING,
                    'group_ids' => Types::JSON,
                    'payload_json' => Types::JSON,
                ]
            );
        } catch (DoctrineException $exception) {
            throw new RuntimeException('Impossibile salvare la mix: ' . $exception->getMessage(), 0, $exception);
        }

        $mixId = (int) $this->connection->lastInsertId();

        return $this->getMix($mixId);
    }

    /**
     * @param array<int, string> $groupIds
     * @param array<string, mixed> $payload
     */
    public function updateMix(
        int $id,
        string $name,
        array $groupIds,
        array $payload,
        ?string $missionName,
        ?string $missionTheatre,
        ?string $missionDate
    ): ?array {
        try {
            $this->connection->executeStatement(
                'UPDATE mixes
                 SET name = :name,
                     mission_name = :mission_name,
                     mission_theatre = :mission_theatre,
                     mission_date = :mission_date,
                     group_ids = :group_ids,
                     payload_json = :payload_json
                 WHERE id = :id',
                [
                    'id' => $id,
                    'name' => $name,
                    'mission_name' => $missionName,
                    'mission_theatre' => $missionTheatre,
                    'mission_date' => $missionDate,
                    'group_ids' => $groupIds,
                    'payload_json' => $payload,
                ],
                [
                    'id' => Types::INTEGER,
                    'name' => Types::STRING,
                    'mission_name' => Types::STRING,
                    'mission_theatre' => Types::STRING,
                    'mission_date' => Types::STRING,
                    'group_ids' => Types::JSON,
                    'payload_json' => Types::JSON,
                ]
            );
        } catch (DoctrineException $exception) {
            throw new RuntimeException('Impossibile aggiornare la mix: ' . $exception->getMessage(), 0, $exception);
        }

        return $this->getMix($id);
    }

    /**
     * @param array<string, mixed> $row
     */
    private function hydrateRow(array $row, bool $includePayload): array
    {
        $groupIds = $this->decodeJsonArray($row['group_ids'] ?? null);

        $payload = null;
        if ($includePayload) {
            $payload = $this->decodeJson($row['payload_json'] ?? null);
        }

        return array_filter(
            [
                'id' => isset($row['id']) ? (int) $row['id'] : null,
                'name' => $row['name'] ?? null,
                'mission_name' => $row['mission_name'] ?? null,
                'mission_theatre' => $row['mission_theatre'] ?? null,
                'mission_date' => $row['mission_date'] ?? null,
                'group_ids' => $groupIds,
                'group_count' => count($groupIds),
                'payload' => $payload,
                'created_at' => $row['created_at'] ?? null,
            ],
            static fn ($value) => $value !== null
        );
    }

    /**
     * @return array<int, string>
     */
    private function decodeJsonArray(mixed $value): array
    {
        if ($value === null) {
            return [];
        }

        if (is_array($value)) {
            return array_values(
                array_filter(
                    array_map(
                        static fn ($item): ?string => is_scalar($item) ? (string) $item : null,
                        $value
                    ),
                    static fn (?string $item): bool => $item !== null && $item !== ''
                )
            );
        }

        if (!is_string($value) || trim($value) === '') {
            return [];
        }

        try {
            $decoded = json_decode($value, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return [];
        }

        if (!is_array($decoded)) {
            return [];
        }

        return array_values(
            array_filter(
                array_map(
                    static fn ($item): ?string => is_scalar($item) ? (string) $item : null,
                    $decoded
                ),
                static fn (?string $item): bool => $item !== null && $item !== ''
            )
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function decodeJson(mixed $value): array
    {
        if ($value === null) {
            return [];
        }

        if (is_array($value)) {
            return $value;
        }

        if (!is_string($value) || trim($value) === '') {
            return [];
        }

        try {
            $decoded = json_decode($value, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return [];
        }

        return is_array($decoded) ? $decoded : [];
    }
}
