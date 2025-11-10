<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20241006123000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Crea tabella airports per la gestione degli aeroporti';
    }

    public function up(Schema $schema): void
    {
        if ($schema->hasTable('airports')) {
            return;
        }

        $table = $schema->createTable('airports');
        $table->addColumn('id', 'integer', [
            'autoincrement' => true,
            'unsigned' => true,
        ]);
        $table->addColumn('name', 'string', [
            'length' => 150,
        ]);
        $table->addColumn('dcs_code', 'string', [
            'length' => 50,
        ]);
        $table->addColumn('runways', 'json', []);
        $table->addColumn('tacan', 'string', [
            'length' => 50,
            'notnull' => false,
        ]);
        $table->addColumn('frequencies', 'json', []);
        $table->setPrimaryKey(['id']);
        $table->addUniqueIndex(['dcs_code'], 'uniq_airports_dcs_code');
    }

    public function down(Schema $schema): void
    {
        if ($schema->hasTable('airports')) {
            $schema->dropTable('airports');
        }
    }
}
