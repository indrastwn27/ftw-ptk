<?php
require __DIR__ . '/vendor/autoload.php';
$app = require_once __DIR__ . '/bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

use Illuminate\Support\Facades\DB;

function pgVal($val) {
    if ($val === null) return 'NULL';
    if (is_bool($val)) return $val ? 'TRUE' : 'FALSE';
    if (is_int($val) || is_float($val)) return (string) $val;
    return "'" . str_replace("'", "''", (string) $val) . "'";
}

$sql = "-- MIGRASI DATA LARAVEL -> SUPABASE (PostgreSQL)\nBEGIN;\n\n";

// 1. Export Employees
$employees = DB::table('employees')->orderBy('id')->get();
foreach ($employees as $e) {
    $sql .= sprintf(
        "INSERT INTO public.employees (id, nipp_nrp, nama_lengkap, tanggal_lahir, golongan_darah, status_karyawan, jabatan, group_regu, is_active, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING;\n",
        pgVal((int) $e->id),
        pgVal($e->nipp_nrp ?? ''),
        pgVal($e->nama_lengkap ?? ''),
        pgVal($e->tanggal_lahir ?? null),
        pgVal($e->golongan_darah ?? null),
        pgVal($e->status_karyawan ?? 'TAD'),
        pgVal($e->jabatan ?? '-'),
        pgVal($e->group_regu ?? 'A'),
        pgVal((bool) ($e->is_active ?? true)),
        pgVal($e->created_at ?? now()->toDateTimeString()),
        pgVal($e->updated_at ?? now()->toDateTimeString())
    );
}
$sql .= "\n";

// 2. Export Fit To Work Logs
$logs = DB::table('fit_to_work_logs')->orderBy('id')->get();
foreach ($logs as $l) {
    $sql .= sprintf(
        "INSERT INTO public.fit_to_work_logs (id, employee_id, tanggal, shift, status_kehadiran, sistolik, diastolik, map_score, suhu_badan, saturasi, nadi, berat_badan, status_final, catatan, created_at, updated_at) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT (id) DO NOTHING;\n",
        pgVal((int) $l->id),
        pgVal((int) $l->employee_id),
        pgVal($l->tanggal),
        pgVal($l->shift ?? 'Pagi'),
        pgVal($l->status_kehadiran ?? 'Hadir'),
        pgVal((int) ($l->sistolik ?? 0)),
        pgVal((int) ($l->diastolik ?? 0)),
        pgVal($l->map_score !== null ? (float) $l->map_score : null),
        pgVal((float) ($l->suhu_badan ?? 0)),
        pgVal((int) ($l->saturasi ?? 0)),
        pgVal((int) ($l->nadi ?? 0)),
        pgVal($l->berat_badan !== null ? (float) $l->berat_badan : null),
        pgVal($l->status_final ?? 'Hijau'),
        pgVal($l->catatan ?? null),
        pgVal($l->created_at ?? now()->toDateTimeString()),
        pgVal($l->updated_at ?? now()->toDateTimeString())
    );
}

// 3. Sinkronkan Sequence Auto-Increment PostgreSQL agar input baru tidak bentrok ID
$sql .= "\nSELECT setval(pg_get_serial_sequence('public.employees', 'id'), COALESCE((SELECT MAX(id) FROM public.employees), 1));\n";
$sql .= "SELECT setval(pg_get_serial_sequence('public.fit_to_work_logs', 'id'), COALESCE((SELECT MAX(id) FROM public.fit_to_work_logs), 1));\n";
$sql .= "\nCOMMIT;\n";

file_put_contents('migrasi_ke_supabase.sql', $sql);
echo "[OK] Berhasil export " . count($employees) . " karyawan & " . count($logs) . " log FTW ke migrasi_ke_supabase.sql\n";
