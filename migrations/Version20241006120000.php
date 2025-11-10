<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20241006120000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Crea la tabella mixes per salvare le mix di missione';
    }

    public function up(Schema $schema): void
    {
        if ($schema->hasTable('mixes')) {
            return;
        }

        $table = $schema->createTable('mixes');
        $table->addColumn('id', 'integer', [
            'autoincrement' => true,
            'unsigned' => true,
        ]);
        $table->addColumn('name', 'string', [
            'length' => 191,
        ]);
        $table->addColumn('mission_name', 'string', [
            'length' => 191,
            'notnull' => false,
        ]);
        $table->addColumn('mission_theatre', 'string', [
            'length' => 191,
            'notnull' => false,
        ]);
        $table->addColumn('mission_date', 'string', [
            'length' => 64,
            'notnull' => false,
        ]);
        $table->addColumn('group_ids', 'json');
        $table->addColumn('payload_json', 'json');
        $table->addColumn('created_at', 'datetime', [
            'default' => 'CURRENT_TIMESTAMP',
        ]);

        $table->setPrimaryKey(['id']);
        $table->addIndex(['created_at'], 'idx_mixes_created_at');
    }

    public function down(Schema $schema): void
    {
        if (!$schema->hasTable('mixes')) {
            return;
        }

        $schema->dropTable('mixes');
    }
}
