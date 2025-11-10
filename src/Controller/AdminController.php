<?php

declare(strict_types=1);

namespace App\Controller;

use App\Entity\Airport;
use App\Repository\AirportRepository;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Annotation\Route;

#[Route(path: '/admin')]
final class AdminController extends AbstractController
{
    #[Route(path: '', name: 'admin_home', methods: ['GET'])]
    public function index(): Response
    {
        return $this->render('admin/dashboard.html.twig');
    }

    #[Route(path: '/mission', name: 'admin_mission_viewer', methods: ['GET'])]
    public function mission(): Response
    {
        return $this->render('admin/mission.html.twig');
    }

    #[Route(path: '/airports', name: 'admin_airports_list', methods: ['GET'])]
    public function list(AirportRepository $airportRepository): Response
    {
        $airports = $airportRepository->findBy([], ['name' => 'ASC']);

        return $this->render('admin/airports/index.html.twig', [
            'airports' => $airports,
        ]);
    }

    #[Route(path: '/airports/new', name: 'admin_airports_new', methods: ['GET', 'POST'])]
    public function create(Request $request, EntityManagerInterface $entityManager): Response
    {
        $airport = new Airport();

        return $this->handleAirportForm($request, $entityManager, $airport, 'admin/airports/new.html.twig');
    }

    #[Route(path: '/airports/{id}/edit', name: 'admin_airports_edit', requirements: ['id' => '\d+'], methods: ['GET', 'POST'])]
    public function edit(Airport $airport, Request $request, EntityManagerInterface $entityManager): Response
    {
        return $this->handleAirportForm($request, $entityManager, $airport, 'admin/airports/edit.html.twig');
    }

    #[Route(path: '/airports/{id}/delete', name: 'admin_airports_delete', requirements: ['id' => '\d+'], methods: ['POST'])]
    public function delete(Airport $airport, EntityManagerInterface $entityManager, Request $request): RedirectResponse
    {
        $token = (string) $request->request->get('_token', '');
        if (!$this->isCsrfTokenValid('delete_airport_' . $airport->getId(), $token)) {
            $this->addFlash('error', 'Token CSRF non valido.');
            return $this->redirectToRoute('admin_airports_list');
        }

        $entityManager->remove($airport);
        $entityManager->flush();

        $this->addFlash('success', sprintf('Aeroporto "%s" eliminato con successo.', $airport->getName()));

        return $this->redirectToRoute('admin_airports_list');
    }

    private function handleAirportForm(
        Request $request,
        EntityManagerInterface $entityManager,
        Airport $airport,
        string $template
    ): Response {
        $errors = [];

        $isNew = $airport->getId() === null;

        if ($request->isMethod('POST')) {
            $name = trim((string) $request->request->get('name', ''));
            $dcsCode = trim((string) $request->request->get('dcs_code', ''));
            $tacan = trim((string) $request->request->get('tacan', ''));

            if ($name === '') {
                $errors[] = 'Il nome è obbligatorio.';
            }

            if ($dcsCode === '') {
                $errors[] = 'Il codice DCS è obbligatorio.';
            }

            $runwayNumbers = $request->request->all('runway_number');
            $runwayLengths = $request->request->all('runway_length');

            $runways = [];
            foreach ($runwayNumbers as $index => $number) {
                $number = trim((string) $number);
                $lengthRaw = $runwayLengths[$index] ?? null;
                if ($number === '' && ($lengthRaw === null || $lengthRaw === '')) {
                    continue;
                }

                if ($number === '') {
                    $errors[] = 'Ogni pista deve avere un numero.';
                    continue;
                }

                if (!is_numeric($lengthRaw)) {
                    $errors[] = sprintf('La lunghezza per la pista %s deve essere un numero.', $number);
                    continue;
                }

                $length = (float) $lengthRaw;
                if ($length <= 0) {
                    $errors[] = sprintf('La lunghezza per la pista %s deve essere positiva.', $number);
                    continue;
                }

                $runways[] = [
                    'number' => $number,
                    'length' => $length,
                ];
            }

            if ($runways === []) {
                $errors[] = 'Inserisci almeno una pista.';
            }

            $frequencyValues = $request->request->all('frequency');
            $frequencies = [];
            foreach ($frequencyValues as $frequencyRaw) {
                if ($frequencyRaw === null || $frequencyRaw === '') {
                    continue;
                }

                if (!is_numeric($frequencyRaw)) {
                    $errors[] = 'Ogni frequenza deve essere un valore numerico.';
                    continue;
                }

                $floatValue = (float) $frequencyRaw;
                if ($floatValue <= 0) {
                    $errors[] = 'Ogni frequenza deve essere positiva.';
                    continue;
                }

                $frequencies[] = $floatValue;
            }

            if ($frequencies === []) {
                $errors[] = 'Inserisci almeno una frequenza.';
            }

            if ($errors === []) {
                $airport
                    ->setName($name)
                    ->setDcsCode($dcsCode)
                    ->setRunways($runways)
                    ->setTacan($tacan !== '' ? $tacan : null)
                    ->setFrequencies($frequencies);

                $entityManager->persist($airport);
                $entityManager->flush();

                $message = $isNew ? 'Aeroporto creato con successo.' : 'Aeroporto aggiornato con successo.';
                $this->addFlash('success', $message);

                return $this->redirectToRoute('admin_airports_list');
            }
        }

        return $this->render($template, [
            'airport' => $airport,
            'errors' => $errors,
            'form' => [
                'name' => $request->request->get('name', $airport->getName() ?? ''),
                'dcs_code' => $request->request->get('dcs_code', $airport->getDcsCode() ?? ''),
                'tacan' => $request->request->get('tacan', $airport->getTacan() ?? ''),
                'runways' => $request->request->all('runway_number') !== [] || $request->request->all('runway_length') !== []
                    ? $this->mergeRunwayInputs(
                        $request->request->all('runway_number'),
                        $request->request->all('runway_length')
                    )
                    : $airport->getRunways(),
                'frequencies' => $request->request->all('frequency') !== []
                    ? array_map('strval', $request->request->all('frequency'))
                    : array_map(
                        static fn (float $value): string => (string) $value,
                        $airport->getFrequencies()
                    ),
            ],
        ]);
    }

    /**
     * @param array<int, mixed> $numbers
     * @param array<int, mixed> $lengths
     *
     * @return array<int, array{number:string,length:string}>
     */
    private function mergeRunwayInputs(array $numbers, array $lengths): array
    {
        $result = [];
        $max = max(count($numbers), count($lengths));

        for ($i = 0; $i < $max; $i++) {
            $result[] = [
                'number' => isset($numbers[$i]) ? (string) $numbers[$i] : '',
                'length' => isset($lengths[$i]) ? (string) $lengths[$i] : '',
            ];
        }

        if ($result === []) {
            $result[] = [
                'number' => '',
                'length' => '',
            ];
        }

        return $result;
    }
}
