<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\AirportRepository;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(repositoryClass: AirportRepository::class)]
#[ORM\Table(name: 'airports')]
class Airport
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: 'integer')]
    private ?int $id = null;

    #[ORM\Column(type: 'string', length: 150)]
    private string $name = '';

    #[ORM\Column(type: 'string', length: 50)]
    private string $dcsCode = '';

    #[ORM\Column(type: 'json')]
    private array $runways = [];

    #[ORM\Column(type: 'string', length: 50, nullable: true)]
    private ?string $tacan = null;

    #[ORM\Column(type: 'json')]
    private array $frequencies = [];

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getName(): string
    {
        return $this->name;
    }

    public function setName(string $name): self
    {
        $this->name = $name;
        return $this;
    }

    public function getDcsCode(): string
    {
        return $this->dcsCode;
    }

    public function setDcsCode(string $dcsCode): self
    {
        $this->dcsCode = $dcsCode;
        return $this;
    }

    /**
     * @return array<int, array{number:string,length:float}>
     */
    public function getRunways(): array
    {
        return $this->runways;
    }

    /**
     * @param array<int, array{number:string,length:float}> $runways
     */
    public function setRunways(array $runways): self
    {
        $this->runways = $runways;
        return $this;
    }

    public function getTacan(): ?string
    {
        return $this->tacan;
    }

    public function setTacan(?string $tacan): self
    {
        $this->tacan = $tacan;
        return $this;
    }

    /**
     * @return array<int, float>
     */
    public function getFrequencies(): array
    {
        return $this->frequencies;
    }

    /**
     * @param array<int, float> $frequencies
     */
    public function setFrequencies(array $frequencies): self
    {
        $this->frequencies = $frequencies;
        return $this;
    }
}
