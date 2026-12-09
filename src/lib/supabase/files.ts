import type { SupabaseClient } from "@supabase/supabase-js";

export type StoredAsset = {
  id: string; student_id: string; assignment_id: string | null; submission_id: string | null;
  original_name: string; mime_type: string; object_path: string; bucket: string;
};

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
