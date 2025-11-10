<?php

declare(strict_types=1);

namespace App\Controller;

use App\Repository\AirportRepository;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Annotation\Route;

#[Route(path: '/api/airports')]
final class AirportApiController extends AbstractController
{
    #[Route(path: '', name: 'api_airports_list', methods: ['GET'])]
    public function list(AirportRepository $airportRepository): JsonResponse
    {
        $airports = $airportRepository->findBy([], ['name' => 'ASC']);

        $result = array_map(static function ($airport): array {
            return [
                'id' => $airport->getId(),
                'name' => $airport->getName(),
                'dcs_code' => $airport->getDcsCode(),
                'tacan' => $airport->getTacan(),
                'runways' => $airport->getRunways(),
                'frequencies' => $airport->getFrequencies(),
            ];
        }, $airports);

        return $this->json(['airports' => $result]);
    }
}
