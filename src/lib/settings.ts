import { supabase, isSupabaseConfigured } from "./supabase";
import { DEFAULT_FTW_SETTING, FtwSetting } from "./types";

export async function fetchFtwSetting(): Promise<FtwSetting> {
  if (!isSupabaseConfigured) return DEFAULT_FTW_SETTING;

  const { data, error } = await supabase
    .from("ftw_settings")
    .select("*")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error || !data) {
    return DEFAULT_FTW_SETTING;
  }

  return {
    ...DEFAULT_FTW_SETTING,
    ...data,
    suhu_unfit_low_max: Number(data.suhu_unfit_low_max),
    suhu_normal_min: Number(data.suhu_normal_min),
    suhu_normal_max: Number(data.suhu_normal_max),
    suhu_unfit_high_min: Number(data.suhu_unfit_high_min),
    suhu_darurat_min: Number(data.suhu_darurat_min),
  };
}
