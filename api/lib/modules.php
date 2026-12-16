<?php
declare(strict_types=1);

/**
 * Modules activables / désactivables depuis Paramètres (config/modules).
 *
 * Stockage : ligne `config` d'id 'modules', value JSON { "unesco": bool }.
 * Un module absent du document prend sa valeur par défaut (MODULE_DEFAULTS).
 * Le module Djerba UNESCO est masqué par défaut : il faut le réactiver
 * explicitement depuis Paramètres → Modules.
 */

const MODULE_DEFAULTS = [
    'unesco' => false,
];

function module_enabled(string $key): bool
{
    static $stored = null;
    if ($stored === null) {
        $stored = [];
        try {
            $stmt = db()->prepare("SELECT value FROM config WHERE id = 'modules' LIMIT 1");
            $stmt->execute();
            $row = $stmt->fetch();
            if ($row && !empty($row['value'])) {
                $decoded = is_string($row['value']) ? json_decode($row['value'], true) : $row['value'];
                if (is_array($decoded)) $stored = $decoded;
            }
        } catch (Throwable $e) {
            error_log('module_enabled: ' . $e->getMessage());
        }
    }
    if (array_key_exists($key, $stored)) return (bool)$stored[$key];
    return (bool)(MODULE_DEFAULTS[$key] ?? true);
}

function require_module(string $key, string $label): void
{
    if (!module_enabled($key)) {
        json_error('module_disabled', "Le module « {$label} » est désactivé.", 404);
    }
}
