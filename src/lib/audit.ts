import type { SupabaseClient } from '@supabase/supabase-js';

export type AuditSource =
  | 'daily_input'
  | 'daily_bulk'
  | 'excel_import'
  | 'master_ftw'
  | 'master_karyawan'
  | 'master_rentang'
  | 'manajemen_akun';

export interface AuditPayload {
  action: 'created' | 'updated' | 'deleted' | 'status_override' | 'imported' | 'bulk_saved';
  source: AuditSource;
  note: string;
  fit_to_work_log_id?: number | null;
  employee_id?: number | null;
  tanggal?: string | null;
  shift?: string | null;
  grup?: string | null;
  is_override?: boolean;
  system_status?: string | null;
  final_status?: string | null;
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
}

export async function recordAuditLog(supabase: SupabaseClient, payload: AuditPayload) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('ftw_audit_logs').insert({
      fit_to_work_log_id: payload.fit_to_work_log_id ?? null,
      employee_id: payload.employee_id ?? null,
      user_id: user?.id ?? null,
      action: payload.action,
      tanggal: payload.tanggal ?? new Date().toISOString().slice(0, 10),
      shift: payload.shift ?? null,
      grup: payload.grup ?? null,
      is_override: payload.is_override ?? false,
      system_status: payload.system_status ?? null,
      final_status: payload.final_status ?? null,
      old_values: payload.old_values ?? null,
      new_values: payload.new_values ?? null,
      source: payload.source,
      note: payload.note,
    });
    if (error) {
      console.error('[AuditLog] Gagal mencatat jejak audit:', error.message);
    }
  } catch (err) {
    console.error('[AuditLog] Exception:', err);
  }
}
