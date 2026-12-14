import type { SupabaseClient } from "@supabase/supabase-js";

export type StoredAsset = {
  id: string; student_id: string; assignment_id: string | null; submission_id: string | null;
  original_name: string; mime_type: string; object_path: string; bucket: string;
};

// Page through metadata: PostgREST's default row cap must not hide older files
// as a student's collection grows. A unique tie-breaker keeps pages stable.
export async function loadAssets(supabase: SupabaseClient, studentIds: string[]) {
  const assets: StoredAsset[] = [];
  if (!studentIds.length) return { data: assets, error: null };
  for (;;) {
    const { data, error } = await supabase.from("file_assets")
      .select("id, student_id, assignment_id, submission_id, original_name, mime_type, object_path, bucket")
      .in("student_id", studentIds).order("created_at", { ascending: false }).order("id")
      .range(assets.length, assets.length + 499);
    if (error) return { data: [], error };
    if (!data?.length) return { data: assets, error: null };
    assets.push(...data);
  }
}

// One request per bucket instead of one round-trip per file.
export async function signAssets(supabase: SupabaseClient, assets: StoredAsset[]) {
  const urls = new Map<string, string>();
  const buckets = [...new Set(assets.map(asset => asset.bucket))];
  await Promise.all(buckets.map(async bucket => {
    const paths = [...new Set(assets.filter(asset => asset.bucket === bucket).map(asset => asset.object_path))];
    const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, 600);
    for (const link of data ?? []) if (link.path && link.signedUrl) urls.set(`${bucket}/${link.path}`, link.signedUrl);
  }));
  return assets.map(asset => ({
    id: asset.id, studentId: asset.student_id, assignmentId: asset.assignment_id, submissionId: asset.submission_id,
    name: asset.original_name, mimeType: asset.mime_type, url: urls.get(`${asset.bucket}/${asset.object_path}`) ?? null,
  }));
}
