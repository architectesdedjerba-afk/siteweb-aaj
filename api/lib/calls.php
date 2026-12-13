<?php
declare(strict_types=1);

/**
 * Appels à candidatures — fonctions partagées (droits, destinataires,
 * notifications et emails, rappels avant la date limite). Chargé par
 * bootstrap.php pour que les rappels puissent tourner à chaque requête.
 */

/**
 * Helpers des appels à candidatures.
 */
const CALL_APPLICATION_STATUSES = ['submitted', 'shortlisted', 'accepted', 'rejected', 'withdrawn'];

function calls_can_manage(array $u): bool
{
    return is_admin($u) || user_has_permission($u, 'calls_manage');
}

/**
 * Adhérents actifs dont le rôle accorde $perm (admins et rôles « accès
 * total » inclus). Retourne uid, email, display_name, first_name.
 */
function calls_users_with_permission(string $perm): array
{
    try {
        $roleIds = ['admin', 'super-admin'];
        foreach (db()->query('SELECT id, permissions, is_all_access FROM roles')->fetchAll() as $r) {
            $perms = is_string($r['permissions']) ? (json_decode((string)$r['permissions'], true) ?: []) : (array)$r['permissions'];
            if ((int)$r['is_all_access'] === 1 || (($perms[$perm] ?? false) === true)) $roleIds[] = (string)$r['id'];
        }
        $roleIds = array_values(array_unique($roleIds));
        $in = implode(',', array_fill(0, count($roleIds), '?'));
        $stmt = db()->prepare(
            "SELECT uid, email, display_name, first_name FROM users
              WHERE status = 'active' AND archived_at IS NULL AND role IN ($in)"
        );
        try {
            $stmt->execute($roleIds);
        } catch (Throwable $e) {
            // Colonne archived_at absente sur une ancienne base.
            $stmt = db()->prepare("SELECT uid, email, display_name, first_name FROM users WHERE status = 'active' AND role IN ($in)");
            $stmt->execute($roleIds);
        }
        return $stmt->fetchAll();
    } catch (Throwable $e) {
        error_log('calls_users_with_permission: ' . $e->getMessage());
        return [];
    }
}

/** Uids des gestionnaires (admins + rôles personnalisés avec calls_manage). */
function calls_manager_uids(): array
{
    $uids = admin_recipient_uids();
    foreach (calls_users_with_permission('calls_manage') as $u) $uids[] = (string)$u['uid'];
    return array_values(array_unique($uids));
}

/**
 * Pièces jointes d'un appel : colonne JSON `attachments`, ou à défaut
 * l'unique pièce des anciennes versions.
 * @return array<int, array{fileId: string, fileName: string}>
 */
function calls_decode_attachments(array $r): array
{
    $list = json_decode((string)($r['attachments'] ?? ''), true);
    if (is_array($list)) return calls_normalize_attachments($list);
    if (!empty($r['attachment_file_id'])) {
        return [['fileId' => (string)$r['attachment_file_id'], 'fileName' => (string)($r['attachment_file_name'] ?? '')]];
    }
    return [];
}

/** Nettoie une liste [{fileId, fileName}] reçue du client (30 pièces max). */
function calls_normalize_attachments($list): array
{
    $out = [];
    $seen = [];
    foreach (is_array($list) ? $list : [] as $a) {
        if (!is_array($a)) continue;
        $id = trim((string)($a['fileId'] ?? ''));
        if ($id === '' || !preg_match('/^[A-Za-z0-9_\-]{1,64}$/', $id) || isset($seen[$id])) continue;
        $seen[$id] = true;
        $out[] = ['fileId' => $id, 'fileName' => mb_substr(trim((string)($a['fileName'] ?? '')), 0, 255)];
        if (count($out) >= 30) break;
    }
    return $out;
}

function calls_site_url(string $path): string
{
    global $CONFIG;
    return rtrim((string)($CONFIG['site']['url'] ?? ''), '/') . $path;
}

function calls_format_date(?string $date): string
{
    if (!$date) return 'sans date limite';
    $ts = strtotime($date);
    return $ts ? date('d/m/Y', $ts) : $date;
}

function calls_user_display_name(array $u): string
{
    return trim((string)($u['first_name'] ?? '')) ?: trim((string)($u['display_name'] ?? ''));
}

/** Email « nouvel appel » à tous les adhérents concernés (via la file). */
function calls_email_published(array $view): void
{
    if (!notification_event_enabled('call_published')) return;
    $summary = trim((string)($view['description'] ?? ''));
    if (mb_strlen($summary) > 600) $summary = rtrim(mb_substr($summary, 0, 600)) . '…';
    $vars = [
        'title'     => (string)($view['title'] ?? ''),
        'category'  => (string)($view['category'] ?? '—'),
        'organizer' => (string)($view['organizer'] ?? 'AAJ'),
        'deadline'  => calls_format_date($view['deadline'] ?? null),
        'summary'   => $summary,
        'callUrl'   => calls_site_url('/espace-adherents?tab=calls&open=' . rawurlencode((string)($view['id'] ?? ''))),
    ];
    $seen = [];
    foreach (calls_users_with_permission('calls_view') as $u) {
        $email = strtolower(trim((string)($u['email'] ?? '')));
        if ($email === '' || isset($seen[$email])) continue;
        if (!notification_email_opted_in((string)$u['uid'], 'call')) continue;
        $seen[$email] = true;
        $v = $vars + ['name' => calls_user_display_name($u)];
        email_queue_add($email, calls_user_display_name($u),
            notification_render('call_published', 'subject', $v),
            notification_render('call_published', 'html', $v), 'call_published');
    }
    foreach (notification_extra_recipients('call_published') as $email) {
        $email = strtolower($email);
        if (isset($seen[$email])) continue;
        $seen[$email] = true;
        $v = $vars + ['name' => ''];
        email_queue_add($email, '', notification_render('call_published', 'subject', $v),
            notification_render('call_published', 'html', $v), 'call_published');
    }
}

/** Accusé de réception au candidat + alerte aux gestionnaires. */
function calls_email_application_received(array $view): void
{
    $event = 'call_application_received';
    if (!notification_event_enabled($event)) return;
    $stmt = db()->prepare('SELECT deadline FROM calls WHERE id = ? LIMIT 1');
    $stmt->execute([(string)($view['callId'] ?? '')]);
    $vars = [
        'name'       => (string)($view['applicantName'] ?? ''),
        'email'      => (string)($view['applicantEmail'] ?? ''),
        'phone'      => (string)($view['applicantPhone'] ?? '—'),
        'title'      => (string)($view['callTitle'] ?? ''),
        'deadline'   => calls_format_date($stmt->fetchColumn() ?: null),
        'motivation' => (string)($view['motivation'] ?? ''),
        'callUrl'    => calls_site_url('/espace-adherents?tab=calls&open=' . rawurlencode((string)($view['callId'] ?? ''))),
        'adminUrl'   => calls_site_url('/espace-adherents?tab=admin-calls&open=' . rawurlencode((string)($view['id'] ?? ''))),
    ];
    if ($vars['email'] !== '') {
        email_queue_add($vars['email'], $vars['name'],
            notification_render($event, 'applicantSubject', $vars),
            notification_render($event, 'applicantHtml', $vars), $event);
    }
    $managerEmails = [];
    foreach (calls_users_with_permission('calls_manage') as $u) {
        if (!empty($u['email']) && notification_email_opted_in((string)$u['uid'], 'call_application')) {
            $managerEmails[] = (string)$u['email'];
        }
    }
    foreach (notification_admin_recipients($event, $managerEmails) as $email) {
        email_queue_add($email, '', notification_render($event, 'adminSubject', $vars),
            notification_render($event, 'adminHtml', $vars), $event);
    }
}

/** Décision sur une candidature → email au candidat. */
function calls_email_application_status(array $row, string $statusLabel): void
{
    $event = 'call_application_status_changed';
    if (!notification_event_enabled($event)) return;
    if (!notification_email_opted_in((string)$row['applicant_uid'], 'call_application_status')) return;
    $stmt = db()->prepare('SELECT email, display_name, first_name FROM users WHERE uid = ? LIMIT 1');
    $stmt->execute([(string)$row['applicant_uid']]);
    $u = $stmt->fetch();
    if (!$u || empty($u['email'])) return;
    $vars = [
        'name'        => calls_user_display_name($u) ?: (string)($row['applicant_name'] ?? ''),
        'title'       => (string)($row['call_title'] ?? ''),
        'status'      => (string)$row['status'],
        'statusLabel' => $statusLabel,
        'callUrl'     => calls_site_url('/espace-adherents?tab=calls&open=' . rawurlencode((string)$row['call_id'])),
    ];
    email_queue_add((string)$u['email'], $vars['name'],
        notification_render($event, 'subject', $vars),
        notification_render($event, 'html', $vars), $event);
    foreach (notification_extra_recipients($event) as $email) {
        email_queue_add($email, '', notification_render($event, 'subject', $vars),
            notification_render($event, 'html', $vars), $event);
    }
}

function calls_notify_published(array $view): void
{
    $deadline = (string)($view['deadline'] ?? '');
    $body = trim((string)($view['organizer'] ?? ''));
    if ($deadline !== '') {
        $ts = strtotime($deadline);
        $body .= ($body !== '' ? ' — ' : '') . 'Date limite : ' . ($ts ? date('d/m/Y', $ts) : $deadline);
    }
    // Seuls les comptes autorisés à consulter les appels (pas les comptes
    // « partenaire », par exemple).
    $uids = array_map(fn($u) => (string)$u['uid'], calls_users_with_permission('calls_view'));
    push_notifications_to_users($uids, [
        'type'     => 'call',
        'title'    => 'Appel à candidatures : ' . (string)($view['title'] ?? ''),
        'body'     => $body !== '' ? $body : null,
        'link'     => '/espace-adherents?tab=calls',
        'icon'     => 'megaphone',
        'priority' => 'normal',
        'data'     => ['callId' => $view['id'] ?? null],
    ]);
    calls_email_published($view);
}

/* ============================================================
 * Rappels avant la date limite
 * ============================================================ */

/**
 * Paliers de rappel : nombre de jours restants → colonne qui mémorise
 * l'envoi. Un appel reçoit au plus un rappel par palier ; s'il est publié
 * à moins de 7 jours de l'échéance, seul le palier le plus proche part.
 */
const CALL_REMINDER_STEPS = [
    7 => 'reminder_7_sent_at',
    1 => 'reminder_1_sent_at',
];

/**
 * Lance les rappels dus. Appelé à chaque requête API (une requête SQL
 * légère quand il n'y a rien à faire) et par le script cron de la file
 * d'emails. Les emails passent par email_queue : rien n'est envoyé
 * pendant la requête.
 *
 * @return int nombre d'appels pour lesquels un rappel a été déclenché
 */
function run_call_deadline_reminders(): int
{
    if (!table_exists('calls') || !column_exists('calls', 'reminder_1_sent_at')) return 0;
    $pdo = db();
    $today = date('Y-m-d');
    $maxDays = max(array_keys(CALL_REMINDER_STEPS));

    $stmt = $pdo->prepare(
        "SELECT * FROM calls
          WHERE status = 'open'
            AND deadline IS NOT NULL
            AND deadline >= ?
            AND deadline <= ?
            AND (reminder_7_sent_at IS NULL OR reminder_1_sent_at IS NULL)"
    );
    $stmt->execute([$today, date('Y-m-d', strtotime("+$maxDays days"))]);
    $due = $stmt->fetchAll();
    if (!$due) return 0;

    // Un seul processus à la fois envoie les rappels.
    $lock = $pdo->query("SELECT GET_LOCK('aaj_call_reminders', 0)")->fetchColumn();
    if ((int)$lock !== 1) return 0;
    $done = 0;
    try {
        foreach ($due as $call) {
            $daysLeft = (int)round((strtotime((string)$call['deadline']) - strtotime($today)) / 86400);
            // Palier le plus proche atteint et non encore envoyé.
            $step = null;
            foreach (array_keys(CALL_REMINDER_STEPS) as $s) {
                if ($daysLeft <= $s && ($step === null || $s < $step)) $step = $s;
            }
            if ($step === null || !empty($call[CALL_REMINDER_STEPS[$step]])) continue;

            // Marque ce palier et les paliers plus lointains (évite un
            // rappel « J-7 » après un rappel « J-1 »), en vérifiant que
            // personne ne l'a fait entre-temps.
            $cols = [];
            $params = [];
            $now = gmdate('Y-m-d H:i:s');
            foreach (CALL_REMINDER_STEPS as $s => $col) {
                if ($s >= $step) {
                    $cols[] = "`$col` = COALESCE(`$col`, ?)";
                    $params[] = $now;
                }
            }
            $params[] = $call['id'];
            $upd = $pdo->prepare(
                'UPDATE calls SET ' . implode(', ', $cols) . ' WHERE id = ? AND `' . CALL_REMINDER_STEPS[$step] . '` IS NULL'
            );
            $upd->execute($params);
            if ($upd->rowCount() === 0) continue;

            calls_send_deadline_reminder($call, $daysLeft);
            $done++;
        }
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('aaj_call_reminders')");
    }
    return $done;
}

function calls_days_left_label(int $daysLeft): string
{
    if ($daysLeft <= 0) return "aujourd'hui";
    if ($daysLeft === 1) return 'demain';
    return "dans $daysLeft jours";
}

/**
 * Rappel aux adhérents qui peuvent candidater et ne l'ont pas encore fait
 * (une candidature retirée compte comme « pas encore candidaté »).
 */
function calls_send_deadline_reminder(array $call, int $daysLeft): void
{
    $apps = db()->prepare("SELECT applicant_uid FROM call_applications WHERE call_id = ? AND status <> 'withdrawn'");
    $apps->execute([$call['id']]);
    $applied = array_flip(array_map('strval', $apps->fetchAll(PDO::FETCH_COLUMN)));

    $recipients = [];
    foreach (calls_users_with_permission('calls_apply') as $u) {
        if (!isset($applied[(string)$u['uid']])) $recipients[] = $u;
    }
    if (!$recipients) return;

    $label = calls_days_left_label($daysLeft);
    $title = (string)$call['title'];
    $callUrlPath = '/espace-adherents?tab=calls&open=' . rawurlencode((string)$call['id']);

    // Notification dans l'espace adhérents.
    push_notifications_to_users(array_map(fn($u) => (string)$u['uid'], $recipients), [
        'type'     => 'call_deadline',
        'title'    => 'Clôture ' . $label . ' : ' . $title,
        'body'     => 'Date limite : ' . calls_format_date($call['deadline']) . '. Vous n’avez pas encore candidaté.',
        'link'     => '/espace-adherents?tab=calls',
        'icon'     => 'megaphone',
        'priority' => $daysLeft <= 1 ? 'high' : 'normal',
        'data'     => ['callId' => $call['id']],
    ]);

    // Email.
    $event = 'call_deadline_reminder';
    if (!notification_event_enabled($event)) return;
    $vars = [
        'title'     => $title,
        'category'  => (string)($call['category'] ?? '—'),
        'organizer' => (string)($call['organizer'] ?? 'AAJ'),
        'deadline'  => calls_format_date($call['deadline']),
        'daysLeft'  => (string)$daysLeft,
        'daysLeftLabel' => $label,
        'callUrl'   => calls_site_url($callUrlPath),
    ];
    $seen = [];
    foreach ($recipients as $u) {
        $email = strtolower(trim((string)($u['email'] ?? '')));
        if ($email === '' || isset($seen[$email])) continue;
        if (!notification_email_opted_in((string)$u['uid'], 'call_deadline')) continue;
        $seen[$email] = true;
        $v = $vars + ['name' => calls_user_display_name($u)];
        email_queue_add($email, calls_user_display_name($u),
            notification_render($event, 'subject', $v),
            notification_render($event, 'html', $v), $event);
    }
}
